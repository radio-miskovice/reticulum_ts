/*
 * Reticulum License
 *
 * Copyright (c) 2016-2025 Mark Qvist
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * - The Software shall not be used in any kind of system which includes amongst
 *   its functions the ability to purposefully do harm to human beings.
 *
 * - The Software shall not be used, directly or indirectly, in the creation of
 *   an artificial intelligence, machine learning or language model training
 *   dataset, including but not limited to any use that contributes to the
 *   training or development of such a model or algorithm.
 *
 * - The above copyright notice and this permission notice shall be included in
 *   all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

// TypeScript implementation of the original Identity.py from Reticulum

import * as crypto from "crypto";
import * as fs from "fs";
import * as fsPromises from "fs/promises";
import * as path from "path";
import { encode, decode } from 'msgpack-buffer';
import {
  DERIVED_KEY_LENGTH,
  NAME_HASH_BYTES,
  SIG_BYTES,
  TRUNCATED_HASH_BYTES,
  exportPrivateBytes,
  exportPublicBytes,
  fullHash,
  hkdf,
  loadEd25519PrivateKey,
  loadX25519PrivateKey,
  publicKeyFromBytes,
  Token,
  truncatedHash
} from "./Cryptography";
import { Destination } from "./Destination";
import { ContextFlag, Packet, PacketContext, PacketHeader, PacketType, ProofDestination } from "./Packet";
import { LogLevel, prettyHexrep, rnsLog, traceException } from "./RNS";
import { Reticulum } from "./Reticulum";
import { Transport, TransportHandling } from "./Transport";
import { BufferMap } from "buffer-collections";

type StoredDestinations = BufferMap<[number, Buffer, Buffer, Buffer | undefined]>;
// value is [timestamp (seconds), packet_hash (Buffer), public_key (Buffer), app_data (Buffer or undefined)]

/** X.25519 ratchet key size in bits. */
const RATCHETSIZE = 256;

/** X.25519 ratchet key size in bytes. */
const RATCHET_BYTES = RATCHETSIZE / 8;

/**
 * This class is used to manage identities in Reticulum. It provides methods
 * for encryption, decryption, signatures and verification, and is the basis
 * for all encrypted communication over Reticulum networks.
 */
export class Identity {
  /** The curve used for Elliptic Curve DH key exchanges */
  static readonly CURVE = "Curve25519";

  /** X.25519 key size in bits. A complete key is the concatenation of a 256 bit encryption key, and a 256 bit signing key. */
  static readonly KEYSIZE = 256 * 2;
  static readonly KEYSIZE_BYTES = Identity.KEYSIZE / 8;

  /** The expiry time for received ratchets in seconds, defaults to 30 days. */
  static readonly RATCHET_EXPIRY = 60 * 60 * 24 * 30;

  // Static storage for known destinations and ratchets
  private static knownDestinations: StoredDestinations = new BufferMap(); // Cached identities of known destinations
  private static knownRatchets: BufferMap<Buffer> = new BufferMap(); // Forward-secret ratchet keys indexed by destination hash
  private static savingKnownDestinations = false; // Flag to prevent concurrent saves

  // Instance properties for encryption key material
  private prv?: crypto.KeyObject; // X25519 private key for encryption (ECDH)
  private prvBytes?: Buffer; // X25519 private key bytes
  private sigPrv?: crypto.KeyObject; // Ed25519 private key for signatures
  private sigPrvBytes?: Buffer; // Ed25519 private key bytes

  // Instance properties for public keys
  private pub?: crypto.KeyObject; // X25519 public key for encryption
  private pubBytes?: Buffer; // X25519 public key bytes
  private sigPub?: crypto.KeyObject; // Ed25519 public key for signature verification
  private sigPubBytes?: Buffer; // Ed25519 public key bytes

  // Identity identifiers
  public hash?: Buffer; // Truncated hash of the public key (destination identifier)
  public hexhash?: string; // Hex representation of the identity hash
  public appData?: Buffer; // Application-specific data associated with this identity

  /**
   * Remember a destination's identity for future reference.
   * @param packetHash from the packet that announced this destination
   * @param destinationHash
   * @param {Buffer} publicKey Public key bytes of the destination
   * @param {Buffer | undefined} appData Application data associated with the destination
   */
  static remember(
    packetHash: Buffer,
    destinationHash: Buffer,
    publicKey: Buffer,
    appData?: Buffer,
  ): void {
    if (publicKey.length !== Identity.KEYSIZE_BYTES) {
      throw new TypeError(
        `Can't remember destination${prettyHexrep(
          destinationHash,
        )}, the public key size of ${publicKey.length} is not valid.`,
      );
    }
    if (destinationHash.length !== TRUNCATED_HASH_BYTES) {
      throw new TypeError(
        `Can't remember destination, the destination hash size of ${destinationHash.length} is not valid. Expected ${TRUNCATED_HASH_BYTES} bytes.`,
      );
    }
    Identity.knownDestinations.set(destinationHash, [
      Date.now() / 1000,
      packetHash,
      publicKey,
      appData,
    ]);
  }

  /**
   *  Recall identity for a destination or identity hash. By default, this function
      will return the identity associated with a given *destination* hash. As an
      example, if you know the ``lxmf.delivery`` destination hash of an endpoint,
      this function will return the associated underlying identity. You can also
      search for an identity from a known *identity hash*, by setting the
      ``from_identity_hash`` argument.
   * @param targetHash  {Buffer} Destination or identity hash 
   * @param fromIdentityHash {boolean} Whether to search based on identity hash instead of destination hash
   * @returns {Identity}  that can be used to create a {Destination} instance, or undefined if not found 
   */
  static recall(
    targetHash: Buffer,
    fromIdentityHash: boolean = false,
  ): Identity | undefined {
    if (fromIdentityHash) {
      for (const [destHash, identityData] of Identity.knownDestinations) {
        if (targetHash.equals(truncatedHash(identityData[2]))) {
          const identity = new Identity(false);
          identity.loadPublicKey(identityData[2]);
          identity.appData = identityData[3];
          return identity;
        }
      }
      return undefined;
    } else {
      if (Identity.knownDestinations.has(targetHash)) {
        const identityData = Identity.knownDestinations.get(targetHash)!;
        const identity = new Identity(false);
        identity.loadPublicKey(identityData[2]);
        identity.appData = identityData[3];
        return identity;
      } else {
        for (const registeredDestination of Transport.getInstance().destinations.values()) {
          if (targetHash.equals(registeredDestination.hash) ) {
            if( registeredDestination.identity) {
            const identity = new Identity(false);
            identity.loadPublicKey(registeredDestination.identity.getPublicKey());
            identity.appData = undefined;
            return identity;
            }
            return undefined;
          }
        }
        return undefined;
      }
    }
  }

  /**
   * Recall last heard app_data for a destination hash.
   * @param destinationHash {Buffer} destination hash
   * @returns {Buffer | undefined} last heard app_data or undefined if not found
   */
  static recallAppData(destinationHash: Buffer): Buffer | undefined {
    const identityData = Identity.knownDestinations.get(destinationHash);
    return identityData ? identityData[3] : undefined;
  }

  /**
   * Save data from known destinations instance property to disk.
   * NOTE: Made public for testing compatibility with Python implementation.
   */
  static async saveKnownDestinations(): Promise<void> {
    // TODO: Improve the storage method so we don't have to
    // deserialize and serialize the entire table on every
    // save, but the only changes. It might be possible to
    // simply overwrite on exit now that every local client
    // disconnect triggers a data persist.
    if (Identity.savingKnownDestinations) {
      rnsLog(
        "Already saving known destinations, skipping concurrent save request.",
        LogLevel.WARNING,
      );
      return; // Avoid concurrent saves
    }
    Identity.savingKnownDestinations = true;

    try {
      const saveStart = Date.now(); // in milliseconds, but we will convert to seconds for logging if it takes a while
      const knownDestinationsPath = path.join(
        Reticulum.storagepath,
        "known_destinations",
      );
      let storedDestinations: StoredDestinations = new BufferMap();
      
      // Load existing known destinations file
      try {
        if (fs.statSync(knownDestinationsPath).isFile()) {
          try {
            const data = await fs.promises.readFile(knownDestinationsPath);
            // Use custom decoder to properly handle bin-formatted keys (0xC4/C5/C6)
            const decoded = decode(data);
            // Ensure decoded data is a proper BufferMap (not just Map)
            // BufferMap uses content-based comparison for Buffer keys, while Map uses reference equality
            if (decoded instanceof BufferMap) {
              // Already a BufferMap, use directly
              storedDestinations = decoded as StoredDestinations;
            } else {
              // Plain objects cannot have Buffer keys in JavaScript (only string/symbol keys)
              // If we got a plain object, the data format is unexpected - start fresh
              rnsLog(
                `Decoded known destinations is not a Map, got ${typeof decoded}. Starting with empty storage.`,
                LogLevel.WARNING,
              );
              storedDestinations = new BufferMap();
            }
          } catch (error) {
            rnsLog(
              `Could not load known destinations: ${(error as Error).message}`,
              LogLevel.WARNING,
            );
          }
        }
      } catch {
        // File doesn't exist yet, that's okay
      }
      
      // Update stored destinations with known destinations
      // NOTE: in the original python implementation there is try/except block
      // around this loop, but it's not clear what exceptions are expected here.
      if (Identity.knownDestinations instanceof Map || (Identity.knownDestinations && typeof Identity.knownDestinations[Symbol.iterator] === 'function')) {
        for (const [key, value] of Identity.knownDestinations) {
          if (!storedDestinations.has(key)) {
            storedDestinations.set(key, value);
          }
        }
      } else {
        rnsLog(
          `Identity.knownDestinations is not iterable, skipping merge`,
          LogLevel.WARNING,
        );
      }
      
      // the actual save
      rnsLog(
        `Saving ${storedDestinations.size} known destinations to storage...`,
        LogLevel.DEBUG,
      );
      
      // Use custom msgpack encoder that properly handles Buffer keys as binary (0xC4 format)
      // This matches Python RNS's custom umsgpack which encodes bytes as map keys using bin format
      const encoded = encode(storedDestinations);
      await fs.promises.writeFile(knownDestinationsPath, encoded);
      
      const saveTime = (Date.now() - saveStart) / 1000;
      const timeStr = saveTime < 1 
        ? `${(saveTime * 1000).toFixed(2)}ms`
        : `${saveTime.toFixed(2)}s`;
      rnsLog(
        `Saved known destinations to storage in ${timeStr}`,
        LogLevel.DEBUG,
      );
    } catch (error) {
      rnsLog(
        `Could not persist known destinations: ${(error as Error).message}`,
        LogLevel.WARNING,
      );
    } finally {
      Identity.savingKnownDestinations = false;
    }
  }

  /**
   * Loads known destinations from disk. If the file does not exist or is corrupted,
   * known destinations will be an empty map, and the file will be (re-)created on exit.
   * NOTE: Made public for testing compatibility with Python implementation.
   */
  static loadKnownDestinations(): void {
    try {
      const knownIdentitiesPath = path.join(
        Reticulum.storagepath,
        "known_destinations",
      );
      if (fs.statSync(knownIdentitiesPath).isFile()) {
        const data = fs.readFileSync(knownIdentitiesPath);
        
        // Use custom decoder to properly handle bin-formatted keys (0xC4/C5/C6)
        // msgpack-lite would decode these as objects with string keys, mangling bytes > 127
        const decoded = decode(data);
        
        // Ensure decoded data is a proper BufferMap (not just Map)
        // BufferMap uses content-based comparison for Buffer keys, while Map uses reference equality
        if (decoded instanceof BufferMap) {
          // Already a BufferMap, use directly
          Identity.knownDestinations = decoded as StoredDestinations;
        } else if (decoded instanceof Map) {
          // Regular Map - convert to BufferMap to get content-based Buffer key comparison
          Identity.knownDestinations = new BufferMap(Array.from(decoded.entries()));
        } else {
          // Plain objects cannot have Buffer keys in JavaScript (only string/symbol keys)
          // If we got a plain object or other type, the data format is unexpected
          rnsLog(
            `Decoded known destinations is not a Map, got ${typeof decoded}. Initializing empty.`,
            LogLevel.WARNING,
          );
          Identity.knownDestinations = new BufferMap();
        }
        
        rnsLog(
          `Loaded ${Identity.knownDestinations.size} known destination from storage`,
          LogLevel.VERBOSE,
        );
      } else {
        rnsLog(
          `Destinations file does not exist, no known destinations loaded`,
          LogLevel.VERBOSE,
        );
      }
    } catch (error) {
      rnsLog(
        `Could not load known destinations: ${(error as Error).message}`,
        LogLevel.WARNING,
      );
    }
  }

  /**
   * Get the ID of the currently used ratchet key for a given destination hash
   * @param destinationHash {Buffer} Destination hash
   * @returns {Buffer | undefined} Ratchet ID or undefined if no ratchet is currently stored
   */
  static currentRatchetId(destinationHash: Buffer): Buffer | undefined {
    const ratchet = Identity.getRatchet(destinationHash);
    if (ratchet === undefined) {
      return undefined;
    }
    return Identity._getRatchetId(ratchet);
  }

  /**
   *
   * @param {Buffer} ratchetPubBytes
   * @returns {Buffer} Ratchet ID
   */
  static _getRatchetId(ratchetPubBytes: Buffer): Buffer {
    return fullHash(ratchetPubBytes).subarray(
      0,
      NAME_HASH_BYTES
    );
  }

  /**
   *
   * @param {Buffer} ratchet
   * @returns {Buffer} Public key bytes
   */
  static _ratchetPublicBytes(ratchet: Buffer): Buffer {
    // Convert private key bytes to public key bytes
    return exportPublicBytes(loadX25519PrivateKey(ratchet));
  }

  /**
   * Generates a new random ratchet (X25519 private key) for forward-secret key exchange.
   * Ratchets are ephemeral keys that provide forward secrecy by allowing decryption of messages
   * even if long-term keys are compromised.
   * @returns {Buffer} Newly generated ratchet private key bytes
   */
  static _generateRatchet(): Buffer {
    const { privateKey } = crypto.generateKeyPairSync("x25519");
    return exportPrivateBytes(privateKey);
  }

  /**
   * This method is used to store a ratchet to disk.
   * It does not exist as such in the original python code, there it is
   * part of _rememberRatchet. Due to the asynchronous nature of Node.js,
   * it has been separated out here and is not run in a separate thread
   * like in Python, but rather as an asynchronous function.
   * @param destinationHash
   * @param ratchet
   */
  private static async storeRatchet(destinationHash: Buffer, ratchet: Buffer) {
    const hexhash = destinationHash.toString("hex");
    const ratchetData = {
      ratchet: ratchet,
      received: Date.now() / 1000,
    };
    const ratchetDir = path.join(Reticulum.storagepath, "ratchets");
    try {
      const ratchetStat = await fsPromises.stat(ratchetDir).catch(() => undefined);
      if (!ratchetStat) {
        await fsPromises.mkdir(ratchetDir, { recursive: true });
      } else {
        const outpath = path.join(ratchetDir, hexhash + ".out");
        const finalPath = path.join(ratchetDir, hexhash);
        await fsPromises.writeFile(outpath, encode(ratchetData));
        await fsPromises.rename(outpath, finalPath);
      }
    } catch (error) {
      rnsLog(
        `Could not persist ratchet for ${prettyHexrep(
          destinationHash,
        )} to storage.`,
        LogLevel.ERROR,
      );
      rnsLog(
        `The contained exception was: ${(error as Error).message}`,
        LogLevel.ERROR,
      );
      traceException(error as Error);
    }
  }

  /**
   * Original python method _remember_ratchet renamed to _rememberRatchet to
   * follow JavaScript naming conventions.
   * @param destinationHash
   * @param ratchet
   */
  static _rememberRatchet(destinationHash: Buffer, ratchet: Buffer): void {
    try {
      const ratchetExists: boolean =
        Identity.knownRatchets.get(destinationHash)?.equals(ratchet) ?? false;
      if (!ratchetExists) {
        // Store immediately in memory to prevent duplicate saves if another ratchet arrives
        Identity.knownRatchets.set(destinationHash, ratchet);
        
        rnsLog(
          `Remembering new ratchet for destination ${prettyHexrep(
            Identity._getRatchetId(ratchet),
          )} for ${prettyHexrep(destinationHash)}`,
          LogLevel.EXTREME,
        );
        if (!Transport.getInstance().isConnectedToSharedInstance) {
          setImmediate(async () => {
            await Identity.storeRatchet(destinationHash, ratchet);
          });
        }
      }
    } catch (error) {
      rnsLog(
        `Could not remember ratchet: ${(error as Error).message}`,
        LogLevel.ERROR,
      );
      rnsLog(
        `The contained exception was: ${(error as Error).message}`,
        LogLevel.ERROR,
      );
      traceException(error as Error);
    }
  }

  /**
   * Periodically cleans up expired ratchets from storage. Ratchets are retained for a limited
   * time (RATCHET_EXPIRY seconds, default 30 days). This method removes stale or corrupted ratchet files.
   */
  private static cleanRatchets(): void {
    rnsLog("Cleaning ratchets...", LogLevel.DEBUG);
    try {
      const now = Date.now() / 1000;
      const ratchetDir = path.join(Reticulum.storagepath, "ratchets");

      if (fs.statSync(ratchetDir, { throwIfNoEntry: false })?.isDirectory()) {
        const files = fs.readdirSync(ratchetDir);

        for (const filename of files) {
          try {
            let expired = false;
            let corrupted = false;
            const filePath = path.join(ratchetDir, filename);

            try {
              const data = fs.readFileSync(filePath);
              const ratchetData = decode(data) as {
                ratchet: Buffer;
                received: number;
              };

              if (now > ratchetData.received + Identity.RATCHET_EXPIRY) {
                expired = true;
              }
            } catch (error) {
              rnsLog(
                `Corrupted ratchet data while reading ${filePath}, removing file`,
                LogLevel.ERROR,
              );
              corrupted = true;
            }

            if (expired || corrupted) {
              fs.unlinkSync(filePath);
            }
          } catch (error) {
            rnsLog(
              `An error occurred while cleaning ratchets, in the processing of ${path.join(
                ratchetDir,
                filename,
              )}.`,
              LogLevel.ERROR,
            );
            rnsLog(
              `The contained exception was: ${(error as Error).message}`,
              LogLevel.ERROR,
            );
          }
        }
      }
    } catch (error) {
      rnsLog(
        `An error occurred while cleaning ratchets. The contained exception was: ${
          (error as Error).message
        }`,
        LogLevel.ERROR,
      );
    }
  }

  /**
   * Retrieves the current ratchet for a given destination hash. First checks in-memory cache,
   * then falls back to loading from disk if not found. Returns undefined if no valid ratchet exists.
   * @param {Buffer} destinationHash - The destination hash to retrieve the ratchet for
   * @returns {Buffer | undefined} The ratchet private key bytes if found and not expired, undefined otherwise
   */
  static getRatchet(destinationHash: Buffer): Buffer | undefined {
    let ratchet = Identity.knownRatchets.get(destinationHash);

    if (!ratchet) {
      const ratchetDir = path.join(Reticulum.storagepath, "ratchets");
      const filePath = path.join(ratchetDir, destinationHash.toString("hex"));
      const stat = fs.statSync(filePath, { throwIfNoEntry: false });

      if (stat?.isFile()) {
        try {
          const data = decode(fs.readFileSync(filePath)) as {
            ratchet: Buffer;
            received: number;
          };
          const now = Date.now() / 1000;
          if (
            now < data.received + Identity.RATCHET_EXPIRY &&
            data.ratchet.length === RATCHET_BYTES
          ) {
            Identity.knownRatchets.set(destinationHash, data.ratchet);
            return data.ratchet;
          }
        } catch (error) {
          rnsLog(
            `An error occurred while loading ratchet data for ${prettyHexrep(
              destinationHash,
            )}.`,
            LogLevel.ERROR,
          );
          rnsLog(
            `The contained exception was: ${(error as Error).message}`,
            LogLevel.ERROR,
          );
        }
      }
    }
    return ratchet;
  }

  /**
   * Validates the announce for a given packet.
   * @param packet The packet to validate
   * @param onlyValidateSignature Whether to only validate the signature without checking destination hash
   * @returns true if the announce is valid, false otherwise
   */
  static validateAnnounce(
    packet: Packet,
    onlyValidateSignature: boolean = false,
  ): boolean {
    try {
      // Import Packet type if needed - using 'any' for now to match Python's duck typing
      if (packet.packetType === PacketType.ANNOUNCE) {
        const keysize = Identity.KEYSIZE_BYTES;
        const ratchetsize = RATCHET_BYTES;
        const nameHashLen = NAME_HASH_BYTES;
        const sigLen = SIG_BYTES;
        const destinationHash = packet.destinationHash;

        // Get public key bytes from announce
        const publicKey = packet.data.subarray(0, keysize);

        let nameHash: Buffer;
        let randomHash: Buffer;
        let ratchet: Buffer;
        let signature: Buffer;
        let appData: Buffer | undefined;

        // If the packet context flag is set, this announce contains a new ratchet
        if (packet.contextFlag === ContextFlag.SET) {
          nameHash = packet.data.subarray(keysize, keysize + nameHashLen);
          randomHash = packet.data.subarray(
            keysize + nameHashLen,
            keysize + nameHashLen + 10,
          );
          ratchet = packet.data.subarray(
            keysize + nameHashLen + 10,
            keysize + nameHashLen + 10 + ratchetsize,
          );
          signature = packet.data.subarray(
            keysize + nameHashLen + 10 + ratchetsize,
            keysize + nameHashLen + 10 + ratchetsize + sigLen,
          );
          appData = Buffer.alloc(0);
          if (
            packet.data.length >
            keysize + nameHashLen + 10 + sigLen + ratchetsize
          ) {
            appData = packet.data.subarray(
              keysize + nameHashLen + 10 + sigLen + ratchetsize,
            );
          }
        } else {
          // If the packet context flag is not set, this announce does not contain a ratchet
          ratchet = Buffer.alloc(0);
          nameHash = packet.data.subarray(keysize, keysize + nameHashLen);
          randomHash = packet.data.subarray(
            keysize + nameHashLen,
            keysize + nameHashLen + 10,
          );
          signature = packet.data.subarray(
            keysize + nameHashLen + 10,
            keysize + nameHashLen + 10 + sigLen,
          );
          appData = Buffer.alloc(0);
          if (packet.data.length > keysize + nameHashLen + 10 + sigLen) {
            appData = packet.data.subarray(keysize + nameHashLen + 10 + sigLen);
          }
        }

        const signedData = Buffer.concat([
          destinationHash,
          publicKey,
          nameHash,
          randomHash,
          ratchet,
          appData,
        ]);

        if (
          !(
            packet.data.length >
            Identity.KEYSIZE_BYTES +
              NAME_HASH_BYTES +
              10 +
              SIG_BYTES
          )
        ) {
          appData = undefined;
        }

        const announcedIdentity = new Identity(false);
        announcedIdentity.loadPublicKey(publicKey);

        if (
          announcedIdentity.pub !== undefined &&
          announcedIdentity.validate(signature, signedData)
        ) {
          if (onlyValidateSignature) {
            return true;
          }

          const hashMaterial = Buffer.concat([
            nameHash,
            announcedIdentity.hash!,
          ]);
          const expectedHash = fullHash(hashMaterial).subarray(
            0,
            TRUNCATED_HASH_BYTES,
          );

          if (destinationHash.equals(expectedHash)) {
            // Check if we already have a public key for this destination
            // and make sure the public key is not different.
            if (Identity.knownDestinations.has(destinationHash)) {
              const knownData = Identity.knownDestinations.get(destinationHash)!;
              if (!publicKey.equals(knownData[2])) {
                // In reality, this should never occur, but in the odd case
                // that someone manages a hash collision, we reject the announce.
                rnsLog(
                  "Received announce with valid signature and destination hash, but announced public key does not match already known public key.",
                  LogLevel.CRITICAL,
                );
                rnsLog(
                  "This may indicate an attempt to modify network paths, or a random hash collision. The announce was rejected.",
                  LogLevel.CRITICAL,
                );
                return false;
              }
            }

            Identity.remember(
              packet.getHash() ?? packet.packetHash,
              destinationHash,
              publicKey,
              appData,
            );

            let signalStr = "";
            if (packet.rssi !== undefined || packet.snr !== undefined) {
              signalStr = " [";
              if (packet.rssi !== undefined) {
                signalStr += `RSSI ${packet.rssi}dBm`;
                if (packet.snr !== undefined) {
                  signalStr += ", ";
                }
              }
              if (packet.snr !== undefined) {
                signalStr += `SNR ${packet.snr}dB`;
              }
              signalStr += "]";
            }

            if (
              packet.transportId !== undefined &&
              packet.transportId !== undefined
            ) {
              rnsLog(
                `Valid announce for ${prettyHexrep(destinationHash)} ${
                  packet.hops
                } hops away, received via ${prettyHexrep(
                  packet.transportId,
                )} on ${packet.receivingInterface}${signalStr}`,
                LogLevel.EXTREME,
              );
            } else {
              rnsLog(
                `Valid announce for ${prettyHexrep(destinationHash)} ${
                  packet.hops
                } hops away, received on ${
                  packet.receivingInterface
                }${signalStr}`,
                LogLevel.EXTREME,
              );
            }

            if (ratchet && ratchet.length > 0) {
              Identity._rememberRatchet(destinationHash, ratchet);
            }

            return true;
          } else {
            rnsLog(
              `Received invalid announce for ${prettyHexrep(
                destinationHash,
              )}: Destination mismatch.`,
              LogLevel.DEBUG,
            );
            return false;
          }
        } else {
          rnsLog(
            `Received invalid announce for ${prettyHexrep(
              destinationHash,
            )}: Invalid signature.`,
            LogLevel.DEBUG,
          );
          return false;
        }
      }

      return false;
    } catch (error) {
      rnsLog(
        `Error occurred while validating announce. The contained exception was: ${
          (error as Error).message
        }`,
        LogLevel.ERROR,
      );
      return false;
    }
  }

  /**
   * Persists known destinations to storage if not connected to shared instance.
   * @returns Promise that resolves when data is persisted
   */
  static async persistData(): Promise<void> {
    if (Transport.getInstance().isConnectedToSharedInstance) {
      return;
    }
    await Identity.saveKnownDestinations();
  }

  /**
   * Handler called on application exit to persist data.
   * @returns Promise that resolves when cleanup completes
   */
  static async exitHandler(): Promise<void> {
    // Persist known destinations if needed
    await Identity.persistData();
  }

  /**
   * Create a new Identity instance from bytes of private key.
   * Can be used to load previously created and saved identities into Reticulum.
   *
   * @param {Buffer} prvBytes - The bytes of a saved private key. **HAZARD!** Never use this to generate a new key by feeding random data in prvBytes.
   * @returns An Identity instance, or undefined if the bytes data was invalid.
   */
  static fromBytes(prvBytes: Buffer): Identity | undefined {
    const identity = new Identity(false);
    if (identity.loadPrivateKey(prvBytes)) {
      return identity;
    }
    return undefined;
  }

  /**
   * Create a new Identity instance from a file.
   * Can be used to load previously created and saved identities into Reticulum.
   *
   * @param {string} filePath - The full path to the saved Identity data.
   * @returns An Identity instance, or undefined if the loaded data was invalid.
   */
  static fromFile(filePath: string): Identity | undefined {
    const identity = new Identity(false);
    if (identity.load(filePath)) {
      return identity;
    }
    return undefined;
  }

  constructor(createKeys: boolean = true) {
    // The original Python code:
    // unlike in Python, these variables are initialized in class declaration
    // self.prv = None;
    // self.prv_bytes = None;
    // self.sig_prv = None;
    // self.sig_prv_bytes = None;

    // self.pub = None;
    // self.pub_bytes = None;
    // self.sig_pub = None;
    // self.sig_pub_bytes = None;

    // self.hash = None;
    // self.hexhash = None;

    if (createKeys) {
      this.createKeys();
    }
  }

  /**
   * Saves the identity to a file. This will write the private key to disk,
   * and anyone with access to this file will be able to decrypt all
   * communication for the identity. Be very careful with this method.
   *
   * @param filePath - The full path specifying where to save the identity.
   * @returns True if the file was saved, otherwise False.
   */
  toFile(filePath: string): boolean {
    try {
      fs.writeFileSync(filePath, this.getPrivateKey());
      return true;
    } catch (e) {
      rnsLog(`Error while saving identity to ${filePath}`, LogLevel.ERROR);
      rnsLog(`The contained exception was: ${(e as Error).message}`, LogLevel.ERROR);
      return false;
    }
  }

  /**
   * Generates new encryption and signing key pairs for the identity.
   */
  createKeys(): void {
    // Generate X25519 key pair for encryption
    const x25519KeyPair = crypto.generateKeyPairSync("x25519");
    this.prv = x25519KeyPair.privateKey;
    this.prvBytes = exportPrivateBytes(this.prv);
    this.pub = x25519KeyPair.publicKey;
    this.pubBytes = exportPublicBytes(this.pub);

    // Generate Ed25519 key pair for signing
    const ed25519KeyPair = crypto.generateKeyPairSync("ed25519");
    this.sigPrv = ed25519KeyPair.privateKey;
    this.sigPrvBytes = exportPrivateBytes(this.sigPrv);
    this.sigPub = ed25519KeyPair.publicKey;
    this.sigPubBytes = exportPublicBytes(this.sigPub);
    this.updateHashes();
  }

  /**
   * Create private key byte array by concatenating the encryption and signing private keys.
   * @returns {Buffer} The private key as bytes.
   */
  getPrivateKey(): Buffer {
    if (!this.prvBytes || !this.sigPrvBytes) {
      throw new Error("Private key not available");
    }
    return Buffer.concat([this.prvBytes, this.sigPrvBytes]);
  }

  /**
   * Get the public key as bytes by concatenating the encryption and signing public keys.
   *
   * @returns {Buffer} The public key as bytes.
   */
  getPublicKey(): Buffer {
    if (!this.pubBytes || !this.sigPubBytes) {
      throw new Error("Public key not available");
    }
    return Buffer.concat([this.pubBytes, this.sigPubBytes]);
  }

  /**
   * Load a private key into the instance.
   *
   * @param {Buffer} prvBytes - The private key as bytes.
   * @returns {boolean} True if the key was loaded, otherwise False.
   */
  loadPrivateKey(prvBytes: Buffer): boolean {
    try {
      const keysize = Identity.KEYSIZE_BYTES / 2;
      this.prvBytes = prvBytes.subarray(0, keysize);
      this.sigPrvBytes = prvBytes.subarray(keysize);
      // Load private keys
      this.prv = loadX25519PrivateKey(this.prvBytes);
      this.sigPrv = loadEd25519PrivateKey(this.sigPrvBytes);
      // Derive public keys
      this.pub = crypto.createPublicKey(this.prv);
      this.pubBytes = exportPublicBytes(this.pub);

      this.sigPub = crypto.createPublicKey(this.sigPrv);
      this.sigPubBytes = exportPublicBytes(this.sigPub);

      this.updateHashes();
      return true;
    } catch (error) {
      rnsLog(
        `Failed to load private key: ${(error as Error).message}`,
        LogLevel.ERROR,
      );
      traceException(error as Error);
      return false;
    }
  }

  /**
   * Checks if this Identity has a private key loaded.
   * @returns {boolean} True if a private key is present, false otherwise
   */
  hasPrivateKey(): boolean {
    return this.prv !== undefined && this.sigPrv !== undefined;
  }

  /**
   * Checks if this Identity has a private signing key loaded.
   * @returns {boolean} True if signing private key is present, false otherwise
   */
  hasSigningPrivateKey(): boolean {
    return this.sigPrv !== undefined;
  }

  /**
   * Gets the signing private key for controlled access.
   * Used by Link to access the identity's signing key without exposing the private property.
   * @returns {crypto.KeyObject | undefined} The Ed25519 signing private key, or undefined if not loaded
   */
  getSigningPrivateKey(): crypto.KeyObject | undefined {
    return this.sigPrv;
  }

  /**
   * Load a public key into the instance.
   * TODO: verify if this method is called immediately after loadPrivateKey in any file in this project
   * (if so, we can optimize by avoiding double loading of public key).
   *
   * @param {Buffer} pubBytes - The public key as bytes.
   */
  loadPublicKey(pubBytes: Buffer): void {
    try {
      const keysize = Identity.KEYSIZE_BYTES / 2;
      this.pubBytes = pubBytes.subarray(0, keysize);
      this.sigPubBytes = pubBytes.subarray(keysize);

      this.pub = publicKeyFromBytes(this.pubBytes, "X25519");
      this.sigPub = publicKeyFromBytes(
        this.sigPubBytes,
        "Ed25519",
      );

      this.updateHashes();
    } catch (error) {
      rnsLog(
        `Error loading public key: ${(error as Error).message}`,
        LogLevel.ERROR,
      );
      traceException(error as Error);
    }
  }

  /**
   * Update the identity hashes based on the current public key.
   */
  updateHashes(): void {
    this.hash = truncatedHash(this.getPublicKey());
    this.hexhash = this.hash.toString("hex");
  }

  /**
   * Load a private key into the instance from a file.
   *
   * @param {string} filePath - The full path to the saved identity file.
   * @returns {boolean} True if the identity was loaded successfully, otherwise False.
   */
  load(filePath: string): boolean {
    try {
      const prvBytes = fs.readFileSync(filePath);
      return this.loadPrivateKey(prvBytes);
    } catch (error) {
      rnsLog(
        `Error loading identity from ${filePath}: ${(error as Error).message}`,
        LogLevel.ERROR,
      );
      return false;
    }
  }

  /**
   * Get the salt value used in key derivation. The salt is derived from the identity's public key hash.
   *
   * @returns {Buffer} Salt bytes used in HKDF key derivation.
   */
  getSalt(): Buffer {
    return this.hash!;
  }

  /**
   * Get the context bytes used in key derivation.
   * @returns {Buffer} Empty buffer for context.
   */
  getContext(): Buffer {
    return Buffer.alloc(0);
  }

  /**
   * Encrypts information for the identity.
   *
   * @param {Buffer} plaintext - The plaintext to be encrypted as bytes.
   * @param {Buffer | undefined} ratchet - Optional ratchet key as bytes.
   * @returns {Buffer} Ciphertext token as bytes.
   * @throws {Error} If the instance does not hold a public key.
   */
  encrypt(plaintext: Buffer, ratchet?: Buffer): Buffer {
    if (!this.pub) {
      throw new Error(
        "Encryption failed because identity does not hold a public key",
      );
    }

    // Generate ephemeral key pair
    const ephemeralKeyPair = crypto.generateKeyPairSync("x25519");
    const ephemeralPubBytes = exportPublicBytes(
      ephemeralKeyPair.publicKey,
    );

    // Perform key exchange
    const sharedSecret = crypto.diffieHellman({
      privateKey: ephemeralKeyPair.privateKey,
      publicKey: ratchet
        ? publicKeyFromBytes(ratchet, "X25519")
        : this.pub,
    });

    // Derive encryption key
    const derivedKey = hkdf(
      DERIVED_KEY_LENGTH,
      sharedSecret,
      this.getSalt(),
      this.getContext()
    );

    const token = new Token(derivedKey); // encapsulates encryption and signing; mode inferred from key length
    const ciphertext = token.encrypt(plaintext); // returns ciphertext as bytes (iv, ciphertext, hmac)
    return Buffer.concat([ephemeralPubBytes, ciphertext]);
  }

  /**
   * Decrypts information for the identity.
   *
   * @param {Buffer} ciphertextToken - The ciphertext to be decrypted as bytes.
   * @param {Buffer[] | undefined} ratchets - Optional array of ratchet keys.
   * @param {boolean} enforceRatchets - Whether to enforce ratchet-only decryption.
   * @returns {Buffer | undefined} Plaintext as bytes, or undefined if decryption fails.
   * @throws {Error} If the instance does not hold a private key.
   */
  decrypt(
    ciphertextToken: Buffer,
    ratchets?: Buffer[],
    enforceRatchets: boolean = false,
    ratchetIdReceiver?: { latestRatchetId?: Buffer },
  ): Buffer | undefined {
    if (!this.prv) {
      throw new Error(
        "Decryption failed because identity does not hold a private key",
      );
    }
    if (ciphertextToken.length <= Identity.KEYSIZE_BYTES / 2) {
      rnsLog(
        "Decryption failed because the token size was invalid.",
        LogLevel.DEBUG,
      );
      return undefined;
    }
    // Here all K.O. criteria are met, proceed with decryption
    try {
      const keysize = Identity.KEYSIZE_BYTES / 2;
      // Token format: [ephemeral_public_key (keysize bytes)][IV (16 bytes)][ciphertext][HMAC (32 bytes)]
      const peerPubBytes = ciphertextToken.subarray(0, keysize);
      const peerPub = publicKeyFromBytes(peerPubBytes, "X25519");
      const ciphertext = ciphertextToken.subarray(keysize);

      let plaintext: Buffer | undefined = undefined;

      // Try ratchets first if provided. Ratchets are ephemeral forward-secret keys.
      // They allow decryption of messages even if long-term keys are compromised.
      if (ratchets) {
        for (const ratchet of ratchets) {
          try {
            const ratchetPrv = loadX25519PrivateKey(ratchet);
            const ratchetId = Identity._getRatchetId(
              exportPublicBytes(
                crypto.createPublicKey(ratchetPrv),
              ),
            );
            // Perform ECDH key exchange with ratchet private key and sender's public key
            const sharedKey = crypto.diffieHellman({
              privateKey: ratchetPrv,
              publicKey: peerPub,
            });
            plaintext = this.decryptInternal(sharedKey, ciphertext);
            if (ratchetIdReceiver) {
              ratchetIdReceiver.latestRatchetId = ratchetId;
            }
            if (plaintext) {
              break;
            }
          } catch {
            continue;
          }
        }
      }

      if (enforceRatchets && !plaintext) {
        rnsLog(
          `Decryption with ratchet enforcement by ${prettyHexrep(this.hash!)} failed. Dropping packet.`,
          LogLevel.DEBUG,
        );
        if (ratchetIdReceiver) {
          ratchetIdReceiver.latestRatchetId = undefined;
        }
        return undefined;
      }

      // Fallback: try decryption with the identity's long-term private key
      if (!plaintext) {
        const sharedKey = crypto.diffieHellman({
          privateKey: this.prv,
          publicKey: peerPub,
        });
        plaintext = this.decryptInternal(sharedKey, ciphertext);
        if (ratchetIdReceiver) {
          ratchetIdReceiver.latestRatchetId = undefined;
        }
      }
      return plaintext;
    } catch (error) {
      rnsLog(
        `Decryption failed: ${(error as Error).message}`,
        LogLevel.DEBUG,
      );
      return undefined;
    }
  }

  /**
   * Decryption proper
   * @param {Buffer} sharedKey
   * @param {Buffer} ciphertext
   * @returns {Buffer | undefined}
   */
  private decryptInternal(sharedKey: Buffer, ciphertext: Buffer): Buffer | undefined {
    try {
      // Derive a key from the shared secret using HKDF with SHA256.
      // This provides key separation and expansion for security.
      const derivedKey = hkdf(
        DERIVED_KEY_LENGTH,
        sharedKey,
        this.getSalt(),
        this.getContext()
      );
      // Token handles both encryption and authentication (HMAC verification).
      // The derived key length determines the cipher mode (AES-128, AES-256, etc).
      const token = new Token(derivedKey);
      const plaintext = token.decrypt(ciphertext);
      return plaintext;
    } catch (error) {
      rnsLog(
        `Token decryption failed: ${(error as Error).message}`,
        LogLevel.EXTREME,
      );
      return undefined;
    }
  }

  /**
   * Signs information by the identity.
   *
   * @param {Buffer} message - The message to be signed as bytes.
   * @returns {Buffer} Signature as bytes.
   * @throws {Error} If the instance does not hold a private key.
   */
  sign(message: Buffer): Buffer {
    if (!this.sigPrv) {
      throw new Error(
        "Signing failed because identity does not hold a private key",
      );
    }
    return crypto.sign(undefined, message, this.sigPrv);
  }

  /**
   * Validates the signature of a signed message.
   *
   * @param {Buffer} signature - The signature to be validated as bytes.
   * @param {Buffer} message - The message to be validated as bytes.
   * @returns {boolean} True if the signature is valid, otherwise False.
   * @throws {Error} If the instance does not hold a public key.
   */
  validate(signature: Buffer, message: Buffer): boolean {
    if (!this.sigPub) {
      throw new Error(
        "Signature validation failed because identity does not hold a public key",
      );
    }
    try {
      return crypto.verify(undefined, message, this.sigPub, signature);
    } catch {
      return false;
    }
  }

  /**
   * Create and send a cryptographic proof for a packet.
   *
   * @param {Packet} packet - The packet to prove.
   * @param {Destination | ProofDestination | undefined} destination - Optional destination for the proof.
   */
  prove(packet: Packet, destination?: Destination | ProofDestination): void {
    const signature = this.sign(packet.packetHash!);
    const proofData = Reticulum.shouldUseImplicitProof()
      ? signature
      : Buffer.concat([packet.packetHash!, signature]);

    if (!destination) {
      destination = new ProofDestination(packet);
    }

    const proof = new Packet(
      destination,
      proofData,
      PacketType.PROOF,
      PacketContext.NONE,
      TransportHandling.BROADCAST,
      PacketHeader.HEADER_1,
      undefined,
      packet.receivingInterface,
    );
    proof.send().catch((e) => {
      rnsLog(`Failed to send proof packet: ${(e as Error).message}`, LogLevel.ERROR);
    });
  }

  /**
   * Get the hexadecimal representation of the identity hash.
   *
   * @returns {string} The hex hash string.
   */
  toString(): string {
    return this.hexhash ?? "";
  }
}

