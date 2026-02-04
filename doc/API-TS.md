# Reticulum TypeScript API Documentation

This document provides a comprehensive reference for all exported APIs in the Reticulum TypeScript implementation.

---

## Table of Contents

- [RNS.ts](#rnsts)
- [Constants.ts](#constantsts)
- [Reticulum.ts](#reticulumts)
- [Identity.ts](#identityts)
- [Destination.ts](#destinationts)
- [Link.ts](#linkts)
- [Packet.ts](#packetts)
- [Transport.ts](#transportts)
- [Resource.ts](#resourcets)
- [Channel.ts](#channelts)
- [StreamBuffer.ts](#streambufferts)
- [Cryptography.ts](#cryptographyts)
- [ConfigSchema.ts](#configschemats)
- [Resolver.ts](#resolverts)
- [platform_utilities.ts](#platform_utilitiests)
- [Interfaces](#interfaces)

---

## RNS.ts

### Module Exports

#### Types and Enums

**LogLevel**

| Member | Value |
|--------|-------|
| NONE | -1 |
| CRITICAL | 0 |
| ERROR | 1 |
| WARNING | 2 |
| NOTICE | 3 |
| INFO | 4 |
| VERBOSE | 5 |
| DEBUG | 6 |
| EXTREME | 7 |

**LogDestination**

| Member | Value |
|--------|-------|
| LOG_STDOUT | 0x91 |
| LOG_FILE | 0x92 |
| LOG_CALLBACK | 0x93 |

#### Constants

```typescript
const __version__ = "0.1.0"
const LOG_MAXSIZE = 5 * 1024 * 1024
let logfile: string | undefined = undefined
let logdest = LogDestination.LOG_STDOUT
let logcall: ((msg: string) => void) | undefined = undefined
let compact_log_fmt = false
const loglevel = { get value(): number; set value(level: number) }
```

#### Functions

```typescript
function getLoglevel(): number
function setLoglevel(level: number): void
function setLogdest(destination: LogDestination, filepath?: string): void
function debug(msg: string): void
function loglevelname(level: LogLevel): string
function version(): string
function hostOS(): string
function isWindows(): boolean
function isDarwin(): boolean
function isLinux(): boolean
function isAndroid(): boolean
function sleep(seconds: number): Promise<void>
function timestampStr(timeS: number): string
function preciseTimestampStr(timeS: number): string
function rnsLog(msg: string, level: LogLevel = LogLevel.NOTICE, overrideDestination: boolean = false, pt: boolean = false): void
function rand(): number
function prettyHexrep(data: Buffer, maxLen?: number): string
function prettySize(sizeBytes: number, suffix: string = "B"): string
function prettyTime(timeSeconds: number, verbose: boolean = false): string
function prettySpeedBps(bps: number): string
function prettyDistanceKm(distanceKm: number): string
function traceException(e: Error): void
```

---

## Constants.ts

### Module Exports

#### Constants

```typescript
const MAX_QUEUED_ANNOUNCES = 16384
const QUEUED_ANNOUNCE_LIFE = 60 * 60 * 24
const ANNOUNCE_CAP = 2
const IFAC_MIN_SIZE = 1
const IFAC_SALT = Buffer.from("adf54d882c9a9b80771eb4995d702d4a3e733391b2a0f53f416d9f907e55cff8", "hex")
const HEADER_MINSIZE = 2 + 1 + TRUNCATED_HASH_BYTES * 1
const HEADER_MAXSIZE = 2 + 1 + TRUNCATED_HASH_BYTES * 2
const MTU = 500
const MDU = MTU - HEADER_MAXSIZE - IFAC_MIN_SIZE
const MINIMUM_BITRATE = 5
const LINK_MTU_DISCOVERY = true
const DEFAULT_PER_HOP_TIMEOUT = 6
```

---

## Reticulum.ts

### Module Exports

#### Types and Enums

```typescript
interface PathTableEntry {
  hash: Buffer
  timestamp: number
  via: Buffer
  hops: number
  expires: number
  interface: string
}

interface RateTableEntry {
  hash: Buffer
  last: number
  rate_violations: number
  blocked_until: number
  timestamps: number[]
}

interface InterfaceStats {
  name: string
  short_name?: string
  hash: Buffer
  type: string
  rxb: number
  txb: number
  status: boolean
  mode?: number
  clients?: number
  parent_interface_name?: string
  parent_interface_hash?: Buffer
  bitrate?: number
  rxs?: number
  txs?: number
  peers?: number
  ifac_signature?: Buffer
  ifac_size?: number
  ifac_netname?: string
  incoming_announce_frequency?: number
  outgoing_announce_frequency?: number
  held_announces?: number
  announce_queue?: number
  i2p_connectable?: boolean
  i2p_b32?: string
  tunnelstate?: string
  airtime_short?: number
  airtime_long?: number
  channel_load_short?: number
  channel_load_long?: number
  noise_floor?: number
  interference?: number
  interference_last_ts?: number
  interference_last_dbm?: number
  cpu_temp?: number
  cpu_load?: number
  mem_load?: number
  switch_id?: Buffer
  via_switch_id?: Buffer
  endpoint_id?: Buffer
  battery_state?: string
  battery_percent?: number
}

interface TransportStats {
  interfaces: InterfaceStats[]
  rxb: number
  txb: number
  rxs: number
  txs: number
  transport_id?: Buffer
  transport_uptime?: number
  probe_responder?: Buffer
}
```

### Reticulum

#### Static Readonly Properties

```typescript
static readonly LINK_MTU_DISCOVERY = true
static readonly MAX_QUEUED_ANNOUNCES = 16384
static readonly QUEUED_ANNOUNCE_LIFE = 60 * 60 * 24
static readonly ANNOUNCE_CAP = 2
static readonly MINIMUM_BITRATE = 5
static readonly DEFAULT_PER_HOP_TIMEOUT = DEFAULT_PER_HOP_TIMEOUT
static readonly RESOURCE_CACHE = 24 * 60 * 60
static readonly JOB_INTERVAL = 5 * 60
static readonly CLEAN_INTERVAL = 15 * 60
static readonly PERSIST_INTERVAL = 60 * 60 * 12
static readonly GRACIOUS_PERSIST_INTERVAL = 60 * 5
```

#### Static Properties

```typescript
static router?: any
static config?: ConfigObj
static userdir = os.homedir()
static configdir?: string
static configpath = ""
static storagepath = ""
static cachepath = ""
static interfacepath = ""
static panicOnInterfaceError = false
```

#### Static Methods

```typescript
static getInstance(): Reticulum | undefined
static createDefaultConfig(configPath: string): boolean
static deleteInterfaces(): void
static getInterfaceStats(): Promise<InterfaceStats[]>
static exitHandler(): void
static sigintHandler(): void
static transportEnabled(): boolean
static linkMtuDiscovery(): boolean
static shouldUseImplicitProof(): boolean
static shouldAllowProbes(): boolean
static handleRpc(requestId: Buffer, data: Buffer, remoteIdentity: Identity | undefined, requestedAt: number, linkId: Buffer): Buffer | undefined
```

#### Instance Properties

```typescript
isConnectedToSharedInstance: boolean = false
localInterfacePort: number = 37428
localControlPort: number = 37429
localSocketPath?: string
shareInstance: boolean = true
sharedInstanceType?: string
```

#### Instance Methods

```typescript
constructor(options?: {...})
async start(): Promise<void>
rpc(method: string, params: any): any
getPathTable(): PathTableEntry[]
getRateTable(): RateTableEntry[]
async applyConfig(): Promise<void>
async getFirstHopTimeout(destinationHash: Buffer): Promise<number>
```

---

## Identity.ts

### Module Exports

#### Types and Enums

None exported.

### Identity

#### Static Readonly Properties

```typescript
static readonly CURVE = "Curve25519"
static readonly KEYSIZE = 256 * 2
static readonly KEYSIZE_BYTES = Identity.KEYSIZE / 8
static readonly RATCHET_EXPIRY = 60 * 60 * 24 * 30
```

#### Static Methods

```typescript
static remember(packetHash: Buffer, destinationHash: Buffer, publicKey: Buffer, appData?: Buffer): void
static recall(targetHash: Buffer, fromIdentityHash: boolean = false): Identity | undefined
static recallAppData(destinationHash: Buffer): Buffer | undefined
static validateAnnounce(packet: Packet, onlyTransportId: boolean = false): boolean
static getRandomHash(): Buffer
static truncatedHash(data: Buffer): Buffer
static fullHash(data: Buffer): Buffer
static fromFile(path: string): Identity | undefined
static fromBytes(privateBytes: Buffer): Identity
static loadKnownDestinations(): void
static exitHandler(): void
```

#### Instance Properties

```typescript
hash?: Buffer
hexhash?: string
appData?: Buffer
```

#### Instance Methods

```typescript
constructor(createKeys: boolean = true)
loadPrivateKey(privateKeyBytes: Buffer): void
loadPublicKey(publicKeyBytes: Buffer): void
toFile(path: string): void
getPrivateKey(): Buffer
getPublicKey(): Buffer
getSigningPublicKey(): Buffer
getSigningPrivateKey(): crypto.KeyObject | undefined
sign(message: Buffer): Buffer
validate(signature: Buffer, message: Buffer): boolean
encrypt(plaintext: Buffer): Buffer
decrypt(ciphertext: Buffer): Buffer
```

---

## Destination.ts

### Module Exports

#### Types and Enums

**DestinationType**

| Member | Value |
|--------|-------|
| SINGLE | 0x00 |
| GROUP | 0x01 |
| PLAIN | 0x02 |
| LINK | 0x03 |

**Prove**

| Member | Value |
|--------|-------|
| NONE | 0x21 |
| APP | 0x22 |
| ALL | 0x23 |

**RequestAllow**

| Member | Value |
|--------|-------|
| NONE | 0x00 |
| ALL | 0x01 |
| LIST | 0x02 |

**Direction**

| Member | Value |
|--------|-------|
| IN | 0x11 |
| OUT | 0x12 |

### Destination

#### Static Readonly Properties

```typescript
static readonly PR_TAG_WINDOW = 30
static readonly RATCHET_COUNT = 512
static readonly RATCHET_INTERVAL = 30 * 60
```

#### Static Methods

```typescript
static expandName(identity: Identity | undefined, appName: string, ...aspects: string[]): string
static hash(identity: Identity | Buffer | undefined, appName: string, ...aspects: string[]): Buffer
static appAndAspectsFromName(fullName: string): [string, string[]]
static hashFromNameAndIdentity(fullName: string, identity: Identity): Buffer
```

#### Instance Properties

```typescript
acceptLinkRequests: boolean = true
callbacks: Callbacks
requestHandlers: Map<string, RequestHandler>
type: DestinationType
direction: number
proofStrategy: number = Prove.NONE
ratchets?: any[]
ratchetsPath?: string
ratchetInterval: number = Destination.RATCHET_INTERVAL
retainedRatchets: number = Destination.RATCHET_COUNT
latestRatchetTime?: number
latestRatchetId?: Buffer
mtu: number = 0
pathResponses: Map<string, [number, Buffer]>
links: Link[]
identity?: Identity
name: string
hash: Buffer
nameHash: Buffer
hexhash: string
defaultAppData?: Buffer | (() => Buffer)
callback?: Function
proofcallback?: Function
```

#### Instance Methods

```typescript
constructor(identity: Identity | undefined, direction: number, type: number, appName: string, ...aspects: string[])
toString(): string
setLinkEstablishedCallback(callback: (link: Link) => void): void
setPacketCallback(callback: (data: Buffer, packet: Packet) => void): void
setProofRequestedCallback(callback: (packet: Packet) => boolean): void
registerRequestHandler(path: string, responseGenerator: ResponseGenerator, allow: number = RequestAllow.NONE, allowedList?: Buffer[], allowRemoteTriggeredCallbacks: boolean | number = false): void
deregisterRequestHandler(path: string): void
announce(appData?: Buffer, pathResponse: boolean = false): void
encrypt(plaintext: Buffer): Buffer
decrypt(ciphertext: Buffer): Buffer
sign(message: Buffer): Buffer
setProofStrategy(proofStrategy: number): void
enforceRatchets(): void
disableRatchets(): void
```

---

## Link.ts

### Module Exports

#### Types and Enums

**LinkState**

| Member | Value |
|--------|-------|
| PENDING | 0x00 |
| HANDSHAKE | 0x01 |
| ACTIVE | 0x02 |
| STALE | 0x03 |
| CLOSED | 0x04 |

**RRStatus**

| Member | Value |
|--------|-------|
| FAILED | 0x00 |
| SENT | 0x01 |
| DELIVERED | 0x02 |
| RECEIVING | 0x03 |
| READY | 0x04 |

### Link

#### Static Readonly Properties

```typescript
static readonly CURVE = "Curve25519"
static readonly ECPUBSIZE = 64
static readonly KEYSIZE = 32
static readonly LINK_MTU_SIZE = 3
static readonly TRAFFIC_TIMEOUT_MIN_MS = 5
static readonly TRAFFIC_TIMEOUT_FACTOR = 6
static readonly KEEPALIVE_MAX_RTT = 1.75
static readonly KEEPALIVE_TIMEOUT_FACTOR = 4
static readonly STALE_GRACE = 5
static readonly KEEPALIVE_MAX = 360
static readonly KEEPALIVE_MIN = 5
static readonly KEEPALIVE = Link.KEEPALIVE_MAX
static readonly STALE_FACTOR = 2
static readonly STALE_TIME = Link.STALE_FACTOR * Link.KEEPALIVE
static readonly WATCHDOG_MAX_SLEEP = 5
static readonly ESTABLISHMENT_TIMEOUT_PER_HOP = DEFAULT_PER_HOP_TIMEOUT
```

#### Static Methods

```typescript
static signallingBytes(mtu: number, mode: number): Buffer
static validateProof(proof: Buffer, linkId: Buffer, peerPubBytes: Buffer): boolean
```

#### Instance Properties

```typescript
mode: number
rtt?: number
mtu: number
mdu: number = 0
establishmentCost = 0
establishmentRate?: number
expectedRate?: number
callbacks: LinkCallbacks = {}
resourceStrategy = ResourceAccept.NONE
lastResourceWindow?: number
lastResourceEifr?: number
outgoingResources: Resource[] = []
incomingResources: Resource[] = []
pendingRequests: RequestReceipt[] = []
lastInbound = 0
lastOutbound = 0
lastKeepalive = 0
lastProof = 0
lastData = 0
tx = 0
rx = 0
txbytes = 0
rxbytes = 0
rssi?: number
snr?: number
q?: number
trafficTimeoutFactor = Link.TRAFFIC_TIMEOUT_FACTOR
keepaliveTimeoutFactor = Link.KEEPALIVE_TIMEOUT_FACTOR
keepalive = Link.KEEPALIVE
staleTime = Link.STALE_TIME
watchdogLock = false
status: LinkState = LinkState.PENDING
activatedAt?: number
type: DestinationType = DestinationType.LINK
owner?: Destination
destination?: Destination
expectedHops?: number
attachedInterface?: Interface
linkId: Buffer
hash: Buffer
initiator: boolean
```

#### Instance Methods

```typescript
constructor(options?: {...})
setLinkEstablishedCallback(callback: (link: Link) => void): void
setLinkClosedCallback(callback: (link: Link) => void): void
setPacketCallback(callback: (plaintext: Buffer, packet: Packet) => void): void
setResourceCallback(callback: (resource: ResourceAdvertisement) => boolean): void
setResourceStartedCallback(callback: (resource: Resource) => void): void
setResourceConcludedCallback(callback: (resource: Resource) => void): void
setRemoteIdentifiedCallback(callback: (link: Link, identity: Identity) => void): void
packet(data: Buffer, packetType: PacketType = PacketType.DATA, context: PacketContext = PacketContext.NONE, headerType: PacketHeader = PacketHeader.HEADER_1, transportType: number = PacketTransportType.BROADCAST, transportId?: Buffer, attachedInterface?: Interface, createReceipt: boolean = true, contextFlag: ContextFlag = ContextFlag.UNSET): Packet | undefined
request(path: string, data?: Buffer, responseCallback?: (receipt: RequestReceipt) => void, failedCallback?: (receipt: RequestReceipt) => void, progressCallback?: (receipt: RequestReceipt) => void, timeout?: number): RequestReceipt | undefined
identify(identity: Identity): void
teardown(): void
close(): void
async inactive_for(): Promise<number>
getRtt(): number | undefined
getAge(): number
getLastResourceWindow(): number | undefined
getLastResourceEifr(): number | undefined
```

### RequestReceipt

#### Instance Properties

```typescript
link: Link
requestId: Buffer
requestSize: number
status: RRStatus = RRStatus.SENT
sent: boolean = false
responseSize: number = 0
response?: Buffer
callbacks: RequestReceiptCallbacks = {}
startedAt: number = 0
```

#### Instance Methods

```typescript
constructor(link: Link, requestId: Buffer, requestSize: number, responseCallback?: (receipt: RequestReceipt) => void, failedCallback?: (receipt: RequestReceipt) => void, progressCallback?: (receipt: RequestReceipt) => void, timeout?: number)
getStatus(): RRStatus
getProgress(): number
```

---

## Packet.ts

### Module Exports

#### Types and Enums

**PacketType**

| Member | Value |
|--------|-------|
| DATA | 0x00 |
| ANNOUNCE | 0x01 |
| LINKREQUEST | 0x02 |
| PROOF | 0x03 |

**PacketTransportType**

| Member | Value |
|--------|-------|
| BROADCAST | 0x00 |
| TRANSPORT | 0x01 |

**PacketHeader**

| Member | Value |
|--------|-------|
| HEADER_1 | 0x00 |
| HEADER_2 | 0x01 |

**ContextFlag**

| Member | Value |
|--------|-------|
| UNSET | 0x00 |
| SET | 0x01 |

**PacketContext**

| Member | Value |
|--------|-------|
| NONE | 0x00 |
| RESOURCE | 0x01 |
| RESOURCE_ADV | 0x02 |
| RESOURCE_REQ | 0x03 |
| RESOURCE_HMU | 0x04 |
| RESOURCE_PRF | 0x05 |
| RESOURCE_ICL | 0x06 |
| RESOURCE_RCL | 0x07 |
| CACHE_REQUEST | 0x08 |
| REQUEST | 0x09 |
| RESPONSE | 0x0a |
| PATH_RESPONSE | 0x0b |
| COMMAND | 0x0c |
| COMMAND_STATUS | 0x0d |
| CHANNEL | 0x0e |
| KEEPALIVE | 0xfa |
| LINKIDENTIFY | 0xfb |
| LINKCLOSE | 0xfc |
| LINKPROOF | 0xfd |
| LRRTT | 0xfe |
| LRPROOF | 0xff |

**PacketReceiptStatus**

| Member | Value |
|--------|-------|
| FAILED | 0x00 |
| SENT | 0x01 |
| DELIVERED | 0x02 |
| CULLED | 0xff |

### Packet

#### Static Readonly Properties

```typescript
static readonly HEADER_MAXSIZE = HEADER_MAXSIZE
static readonly MDU = MDU
static readonly ENCRYPTED_MDU = Math.floor((MDU - TOKEN_OVERHEAD - KEYSIZE / 16) / AES128_BLOCKSIZE) * AES128_BLOCKSIZE - 1
static readonly PLAIN_MDU = MDU
static readonly TIMEOUT_PER_HOP = 6
```

#### Static Methods

```typescript
static createAnnouncePacket(destination: Destination, data: Buffer, isResponse: boolean = false, attachedInterface?: Interface, contextFlag: ContextFlag = ContextFlag.UNSET): Packet
static unpack(raw: Buffer): Packet
```

#### Instance Properties

```typescript
hops: number = 0
header: Buffer = Buffer.alloc(0)
headerType: PacketHeader
packetType: PacketType
transportType: number
context: number
contextFlag: ContextFlag
destination?: Destination
proofDestination?: ProofDestination
transportId?: Buffer
data: Buffer
flags: number = 0
raw?: Buffer
packed: boolean = false
sent: boolean = false
createReceipt: boolean
receipt?: PacketReceipt
fromPacked: boolean = false
MTU: number
sent_at?: number
packetHash?: Buffer
ratchetId?: Buffer
attachedInterface?: any
receivingInterface?: any
rssi?: number
snr?: number
q?: number
ciphertext: Buffer = Buffer.alloc(0)
plaintext: Buffer = Buffer.alloc(0)
destinationHash: Buffer = Buffer.alloc(0)
destinationType: number = 0
link?: Link
mapHash?: Buffer
```

#### Instance Methods

```typescript
constructor(destination: Destination | Link | ProofDestination | undefined, data: Buffer, packet_type: PacketType = PacketType.DATA, context: PacketContext = PacketContext.NONE, transport_type: number = PacketTransportType.BROADCAST, header_type: PacketHeader = PacketHeader.HEADER_1, transport_id?: Buffer, attached_interface?: Interface, create_receipt: boolean = true, context_flag: ContextFlag = ContextFlag.UNSET)
pack(): void
async send(): Promise<PacketReceipt | undefined>
resend(): Promise<PacketReceipt | undefined>
prove(destination?: Destination): boolean
validateProofPacket(proof: Packet): boolean
updateHash(): void
```

### ProofDestination

#### Instance Properties

```typescript
hash: Buffer
type: DestinationType = DestinationType.SINGLE
```

#### Instance Methods

```typescript
constructor(hash: Buffer)
encrypt(plaintext: Buffer): Buffer
decrypt(ciphertext: Buffer): Buffer
```

### PacketReceipt

#### Instance Properties

```typescript
hash: Buffer
packetHash: Buffer
truncatedHash: Buffer
destination: Destination
sentAt: number
proved: boolean = false
status: PacketReceiptStatus = PacketReceiptStatus.SENT
callbacks: PacketReceiptCallbacks = new PacketReceiptCallbacks()
concluded_at?: number
proof_packet?: Packet
rtt?: number
timeout?: number
link?: Link
```

#### Instance Methods

```typescript
constructor(packet: Packet)
setProofStrategy(proofStrategy: number): void
setTimeoutCallback(callback: (receipt: PacketReceipt) => void): void
setDeliveryCallback(callback: (receipt: PacketReceipt) => void): void
getStatus(): PacketReceiptStatus
getRtt(): number | undefined
isExpiryDue(): boolean
checkTimeout(): void
```

---

## Transport.ts

### Module Exports

#### Types and Enums

```typescript
interface AnnounceHandler {
  aspect_filter?: string
  receive_path_responses?: boolean
  received_announce: (destination_hash: Buffer, announced_identity: any, app_data?: Buffer, packet_hash?: Buffer, is_path_response?: boolean) => void
}
```
**TransportHandling**

| Member | Value |
|--------|-------|
| BROADCAST | 0x00 |
| TRANSPORT | 0x01 |
| RELAY | 0x02 |
| TUNNEL | 0x03 |

**PathState**

| Member | Value |
|--------|-------|
| UNKNOWN | 0x00 |
| UNRESPONSIVE | 0x01 |
| RESPONSIVE | 0x02 |

**Reachability**

| Member | Value |
|--------|-------|
| UNREACHABLE | 0x00 |
| DIRECT | 0x01 |
| TRANSPORT | 0x02 |

**PathTableIndex**

| Member | Value |
|--------|-------|
| TIMESTAMP | 0 |
| NEXT_HOP | 1 |
| HOPS | 2 |
| EXPIRES | 3 |
| RANDBLOBS | 4 |
| RVCD_IF | 5 |
| PACKET | 6 |

### Transport

#### Static Readonly Properties

```typescript
static readonly ANNOUNCES_CHECK_INTERVAL = 1.0
static readonly AP_PATH_TIME = 60 * 60 * 24
static readonly APP_NAME = "rnstransport"
static readonly CACHE_CLEAN_INTERVAL = 300.0
static readonly DESTINATION_TIMEOUT = 60 * 60 * 24 * 7
static readonly HASHLIST_MAXSIZE = 1000000
static readonly INTERFACE_JOBS_INTERVAL = 5.0
static readonly JOB_INTERVAL = 0.250
static readonly LINK_TIMEOUT = Link.STALE_TIME * 1.25
static readonly LINKS_CHECK_INTERVAL = 1.0
static readonly LOCAL_CLIENT_CACHE_MAXSIZE = 512
static readonly LOCAL_REBROADCASTS_MAX = 2
static readonly MAX_PR_TAGS = 32000
static readonly MAX_RANDOM_BLOBS = 64
static readonly MAX_RATE_TIMESTAMPS = 16
static readonly MAX_RECEIPTS = 1024
static readonly PATH_REQUEST_GRACE = 0.4
static readonly PATH_REQUEST_MI = 20
static readonly PATH_REQUEST_RG = 1.5
static readonly PATH_REQUEST_TIMEOUT = 15
static readonly PATHFINDER_E = 60 * 60 * 24 * 7
static readonly PATHFINDER_G = 5
static readonly PATHFINDER_M = 128
static readonly PATHFINDER_R = 1
static readonly PATHFINDER_RW = 0.5
static readonly PENDING_PRS_CHECK_INTERVAL = 30.0
static readonly PERSIST_RANDOM_BLOBS = 32
static readonly RECEIPTS_CHECK_INTERVAL = 1.0
static readonly REVERSE_TIMEOUT = 8 * 60
static readonly ROAMING_PATH_TIME = 60 * 60 * 6
static readonly TABLES_CULL_INTERVAL = 5.0
```

#### Static Methods

```typescript
static start(reticulum: Reticulum): Transport
static stop(): void
static getInstance(): Transport
```

#### Instance Methods

```typescript
registerDestination(destination: Destination): void
registerLink(link: Link): void
activateLink(link: Link): void
shouldCache(packet: Packet): boolean
cacheRequest(packetHash: Buffer, destinationHash: Buffer): void
cacheRequestPacket(packet: Packet): void
hasPath(destinationHash: Buffer): boolean
requestPath(destinationHash: Buffer, onInterface?: Interface, tag?: Buffer, recursive: boolean = false): boolean
hopsTo(destinationHash: Buffer): number
nextHop(destinationHash: Buffer): Buffer | undefined
nextHopInterface(destinationHash: Buffer): Interface | undefined
nextHopInterfaceHwMtu(destinationHash: Buffer): number | undefined
getInterfaceStats(): InterfaceStats[]
async getFirstHopTimeout(destinationHash: Buffer): Promise<number>
```

---

## Resource.ts

### Module Exports

#### Types and Enums

**ResourceStatus**

| Member | Value |
|--------|-------|
| NONE | 0x00 |
| QUEUED | 0x01 |
| ADVERTISED | 0x02 |
| TRANSFERRING | 0x03 |
| AWAITING_PROOF | 0x04 |
| ASSEMBLING | 0x05 |
| COMPLETE | 0x06 |
| FAILED | 0x07 |
| CORRUPT | 0x08 |
| REJECTED | 0x00 |

### Resource

#### Static Readonly Properties

```typescript
static readonly AUTO_COMPRESS_MAX_SIZE = 64 * 1024 * 1024
static readonly HASHMAP_IS_EXHAUSTED = 0xff
static readonly HASHMAP_IS_NOT_EXHAUSTED = 0x00
static readonly MAPHASH_LEN = 4
static readonly MAX_ADV_RETRIES = 4
static readonly MAX_EFFICIENT_SIZE = 1 * 1024 * 1024 - 1
static readonly MAX_RETRIES = 16
static readonly METADATA_MAX_SIZE = 16 * 1024 * 1024 - 1
static readonly PART_TIMEOUT_FACTOR = 4
static readonly PART_TIMEOUT_FACTOR_AFTER_RTT = 2
static readonly PER_RETRY_DELAY = 0.5
static readonly PROCESSING_GRACE = 1.0
static readonly PROOF_TIMEOUT_FACTOR = 3
static readonly RANDOM_HASH_SIZE = 4
static readonly RATE_FAST = (50 * 1000) / 8
static readonly RATE_VERY_SLOW = (2 * 1000) / 8
static readonly RESPONSE_MAX_GRACE_TIME = 10
static readonly RETRY_GRACE_TIME = 0.25
static readonly SDU = 465
static readonly SENDER_GRACE_TIME = 10.0
static readonly VERY_SLOW_RATE_THRESHOLD = 2
static readonly WATCHDOG_MAX_SLEEP = 1
static readonly WINDOW = 4
static readonly WINDOW_FLEXIBILITY = 4
static readonly WINDOW_MAX_FAST = 75
static readonly WINDOW_MAX = Resource.WINDOW_MAX_FAST
static readonly WINDOW_MAX_SLOW = 10
static readonly FAST_RATE_THRESHOLD = Resource.WINDOW_MAX_SLOW - Resource.WINDOW - 2
static readonly WINDOW_MAX_VERY_SLOW = 4
static readonly WINDOW_MIN = 2
```

#### Static Methods

```typescript
static reject(advertisementPacket: any): void
static accept(advertisementPacket: any, callback?: (resource: Resource) => void, progressCallback?: (resource: Resource) => void, requestId?: Buffer): Resource | undefined
```

#### Instance Properties

```typescript
status: number
link?: Link
sdu: number
size?: number
totalSize?: number
uncompressedSize?: number
hash?: Buffer
originalHash?: Buffer
randomHash?: Buffer
truncatedHash?: Buffer
encrypted: boolean = false
compressed: boolean = false
split: boolean = false
hasMetadata: boolean = false
metadata?: Buffer
metadataSize: number = 0
segmentIndex: number = 1
totalSegments: number = 1
initiator: boolean = false
callback?: (resource: Resource) => void
progressCallback?: (resource: Resource) => void
maxRetries: number = Resource.MAX_RETRIES
maxAdvRetries: number = Resource.MAX_ADV_RETRIES
retriesLeft: number = Resource.MAX_RETRIES
timeoutFactor: number = 3
partTimeoutFactor: number = Resource.PART_TIMEOUT_FACTOR
senderGraceTime: number = Resource.SENDER_GRACE_TIME
timeout: number
requestId?: Buffer
isResponse?: boolean
autoCompress: boolean
autoCompressLimit: number
autoCompressOption: boolean | number
```

#### Instance Methods

```typescript
constructor(data?: Buffer | fs.ReadStream, link?: any, options?: {...})
setCallback(callback: (resource: Resource) => void): void
setProgressCallback(callback: (resource: Resource) => void): void
cancel(): void
getProgress(): number
```

### ResourceAdvertisement

#### Static Methods

```typescript
static unpack(data: Buffer): ResourceAdvertisement
```

#### Instance Methods

```typescript
constructor(resource?: Resource)
pack(): Buffer
```

---

## Channel.ts

### Module Exports

#### Types and Enums

**SystemMessageTypes**

| Member | Value |
|--------|-------|
| SMT_STREAM_DATA | 0xff00 |

**ChnExcReason**

| Member | Value |
|--------|-------|
| NO_MSG_TYPE | 0 |
| INVALID_MSG_TYPE | 1 |
| NOT_REGISTERED | 2 |
| LINK_NOT_READY | 3 |
| ALREADY_SENT | 4 |
| TOO_BIG | 5 |

### Channel

#### Static Readonly Properties

```typescript
static readonly WINDOW = 2
static readonly WINDOW_MIN = 2
static readonly WINDOW_MIN_LIMIT_SLOW = 2
static readonly WINDOW_MIN_LIMIT_MEDIUM = 5
static readonly WINDOW_MIN_LIMIT_FAST = 16
static readonly WINDOW_MAX_SLOW = 5
static readonly WINDOW_MAX_MEDIUM = 12
static readonly WINDOW_MAX_FAST = 48
static readonly WINDOW_MAX = Channel.WINDOW_MAX_FAST
static readonly FAST_RATE_THRESHOLD = 10
static readonly RTT_FAST = 0.18
static readonly RTT_MEDIUM = 0.75
static readonly RTT_SLOW = 1.45
static readonly WINDOW_FLEXIBILITY = 4
static readonly SEQ_MAX = 0xFFFF
static readonly SEQ_MODULUS = Channel.SEQ_MAX + 1
```

#### Instance Properties

```typescript
outlet: ChannelOutletBase
mdu: number
rtt: number
fastRate: boolean
mediumRate: boolean
```

#### Instance Methods

```typescript
constructor(outlet: ChannelOutletBase)
register_message_type<T extends MessageBase>(messageClass: new () => T, isSystemType: boolean = false): void
addMessageHandler(callback: MessageCallbackType): void
removeMessageHandler(callback: MessageCallbackType): void
isReadyToSend(): boolean
send<T extends MessageBase>(message: T): T
```

### MessageBase

#### Static Properties

```typescript
static MSGTYPE?: number
```

#### Instance Methods

```typescript
abstract pack(): Buffer
abstract unpack(raw: Buffer): void
```

### ChannelException

#### Instance Properties

```typescript
type: ChnExcReason
```

#### Instance Methods

```typescript
constructor(ceType: ChnExcReason, message?: string)
```

### ChannelOutletBase

#### Instance Methods

```typescript
abstract send(raw: Buffer): TPacket
abstract resend(packet: TPacket): TPacket
abstract get mdu(): number
abstract get rtt(): number
abstract get isUsable(): boolean
abstract getPacketState(packet: TPacket): MessageState
abstract timedOut(): void
abstract toString(): string
abstract setPacketTimeoutCallback(packet: TPacket, callback?: (packet: TPacket) => void, timeout?: number): void
abstract setPacketDeliveredCallback(packet: TPacket, callback?: (packet: TPacket) => void): void
abstract getPacketId(packet: TPacket): any
```

### LinkChannelOutlet

#### Instance Methods

```typescript
constructor(link: Link)
send(raw: Buffer): Packet | undefined
resend(packet: Packet): Packet | undefined
get mdu(): number
get rtt(): number
get isUsable(): boolean
getPacketState(packet: Packet): MessageState
timedOut(): void
toString(): string
setPacketTimeoutCallback(packet: Packet, callback?: (packet: Packet) => void, timeout?: number): void
setPacketDeliveredCallback(packet: Packet, callback?: (packet: Packet) => void): void
getPacketId(packet: Packet): any
```

---

## StreamBuffer.ts

### Module Exports

### ChannelStream

#### Instance Methods

```typescript
constructor(channel: Channel, streamId?: number)
write(data: Buffer): number
read(size: number): Buffer | undefined
close(): void
```

---

## Cryptography.ts

### Module Exports

#### Constants

```typescript
const HASHLENGTH = 256
const TRUNCATED_HASHLENGTH = 128
const NAME_HASH_LENGTH = 80
const NAME_HASH_BYTES = NAME_HASH_LENGTH / 8
const KEYSIZE = 256
const KEYSIZE_BYTES = KEYSIZE / 8
const HASH_BYTES = HASHLENGTH / 8
const TRUNCATED_HASH_BYTES = TRUNCATED_HASHLENGTH / 8
const SIG_LENGTH = 512
const SIG_BYTES = SIG_LENGTH / 8
const DERIVED_KEY_LENGTH = 512 / 8
const DERIVED_KEY_LENGTH_LEGACY = 256 / 8
const AES128_BLOCKSIZE = 16
const TOKEN_OVERHEAD = 48
```

#### Functions

```typescript
function hkdf(length: number = 0, deriveFrom: Buffer = Buffer.alloc(0), salt: Buffer = Buffer.alloc(0), context: Buffer = Buffer.alloc(0)): Buffer
function fullHash(data: Buffer): Buffer
function truncatedHash(data: Buffer): Buffer
function getRandomHash(): Buffer
function publicKeyFromBytes(keyBytes: Buffer, curve: "X25519" | "Ed25519"): KeyObject
function loadX25519PrivateKey(privateKeyBytes: Buffer): KeyObject
function loadEd25519PrivateKey(privateKeyBytes: Buffer): KeyObject
function exportPublicBytes(key: KeyObject | JsonWebKey): Buffer
function exportPrivateBytes(key: KeyObject | JsonWebKey): Buffer
```

### Token

#### Static Readonly Properties

```typescript
static readonly TOKEN_OVERHEAD = 48
```

#### Static Methods

```typescript
static generateKey(mode: "AES_128_CBC" | "AES_256_CBC" = "AES_256_CBC"): Buffer
```

#### Instance Methods

```typescript
constructor(key?: Buffer)
verifyHmac(token: Buffer): boolean
encrypt(data: Buffer): Buffer
decrypt(token: Buffer): Buffer
```

---

## ConfigSchema.ts

### Module Exports

#### Types

```typescript
type PropertyType = "string" | "number" | "integer" | "boolean" | "array"

interface SchemaProperty {
  type: PropertyType
  required?: boolean
  default?: any
  description?: string
  arrayItemType?: PropertyType
  target?: string
  enum?: string[]
}

interface ConfigSchema {
  [key: string]: SchemaProperty
}

interface ValidatedConfig {
  [key: string]: any
}
```

#### Constants

```typescript
const LoggingSchema: ConfigSchema
const ReticulumSchema: ConfigSchema
const CommonInterfaceSchema: ConfigSchema
const InterfaceSchemas: Map<string, ConfigSchema>
```

#### Functions

```typescript
function validateConfig(config: ConfigObj, schema: ConfigSchema, sectionName: string): ValidatedConfig
function ValidateSection(section: ConfigObj, schema: ConfigSchema, name?: string): ValidatedConfig
```

---

## Resolver.ts

### Module Exports

### Resolver

#### Static Methods

```typescript
static resolveIdentity(fullName: string): void
```

---

## platform_utilities.ts

### Module Exports

#### Functions

```typescript
function isLinux(): boolean
function isWindows(): boolean
function isDarwin(): boolean
function isAndroid(): boolean
function useEpoll(): boolean
function useAfUnixSockets(): boolean
function getInterfaceIndex(ifname: string): number
function getIPv6ZoneId(ifname: string): string
function formatIPv6WithZone(address: string, ifname: string): string
```

---

## Interfaces

### interfaces/Interface.ts

#### Types and Enums

**InterfaceState**

| Member | Value |
|--------|-------|
| CREATED | 0 |
| INITIALIZING | 1 |
| ONLINE | 2 |
| OFFLINE | 3 |
| FAILED | 4 |

**IFMode**

| Member | Value |
|--------|-------|
| FULL | 0x01 |
| POINT_TO_POINT | 0x02 |
| ACCESS_POINT | 0x03 |
| ROAMING | 0x04 |
| BOUNDARY | 0x05 |
| GATEWAY | 0x06 |

### Interface

#### Static Readonly Properties

```typescript
static readonly DISCOVER_PATHS_FOR = [IFMode.ACCESS_POINT, IFMode.GATEWAY, IFMode.ROAMING]
static readonly IA_FREQ_SAMPLES = 6
static readonly OA_FREQ_SAMPLES = 6
```

#### Instance Properties

```typescript
IN: boolean = false
OUT: boolean = false
FWD: boolean = false
RPT: boolean = false
receives: boolean = false
name?: string
AUTOCONFIGURE_MTU: boolean = false
FIXED_MTU: boolean = false
rxb: number = 0
txb: number = 0
created: number
detached: boolean = false
online: boolean = false
state: InterfaceState = InterfaceState.CREATED
initializationError?: Error
bitrate: number = 62500
hwMtu: number = MTU
parentInterface?: Interface
spawnedInterfaces?: Map<string, Interface>
tunnelId?: Buffer
ingressControl: boolean = true
icMaxHeldAnnounces: number = MAX_HELD_ANNOUNCES
icBurstHold: number = IC_BURST_HOLD
icBurstActive: boolean = false
icBurstActivated: number = 0
icHeldRelease: number = 0
icBurstFreqNew: number = IC_BURST_FREQ_NEW
icBurstFreq: number = IC_BURST_FREQ
icNewTime: number = IC_NEW_TIME
icBurstPenalty: number = IC_BURST_PENALTY
icHeldReleaseInterval: number = IC_HELD_RELEASE_INTERVAL
heldAnnounces: Map<Buffer, AnnouncePacket> = new Map()
iaFreqDeque: number[] = []
oaFreqDeque: number[] = []
announceQueue: AnnounceQueueEntry[] = []
announceCap: number = ANNOUNCE_CAP
announceAllowedAt: number = 0
mode?: IFMode
ifacSize?: number
ifacNetname?: string
ifacNetkey?: string
ifacKey?: Buffer
ifacIdentity?: Identity
ifacSignature?: Buffer
announceRateTarget?: number
announceRateGrace?: number
announceRatePenalty?: number
peers?: Map<string, any>
```

#### Instance Methods

```typescript
constructor()
async initialize(): Promise<void>
processOutgoing(data: Buffer): void
processIncoming(data: Buffer): void
```

### HDLC

#### Static Readonly Properties

```typescript
static readonly FLAG = 0x7E
static readonly ESC = 0x7D
static readonly ESC_MASK = 0x20
```

#### Static Methods

```typescript
static escape(data: Buffer): Buffer
static unescape(data: Buffer): Buffer
```

### interfaces/TCPInterface.ts

### TCPClientInterface

#### Static Readonly Properties

```typescript
static readonly HW_MTU = 262144
static readonly BITRATE_GUESS = 10 * 1000 * 1000
static readonly DEFAULT_IFAC_SIZE = 16
static readonly RECONNECT_WAIT = 5
static readonly MAX_RECONNECT_ATTEMPTS = 100
static readonly HDLC_BUFFER_MAX = 1024 * 1024
```

#### Instance Properties

```typescript
connection: TCPConnection | undefined = undefined
targetHost: string
targetPort: number
```

#### Instance Methods

```typescript
constructor(config: ValidatedConfig, connectedSocket?: net.Socket)
connect(): void
disconnect(): void
```

### TCPServerInterface

#### Static Readonly Properties

```typescript
static readonly HW_MTU = 262144
static readonly BITRATE_GUESS = 10 * 1000 * 1000
static readonly DEFAULT_IFAC_SIZE = 16
```

#### Instance Properties

```typescript
listenIp: string
listenPort: number
i2pTunneled: boolean = false
i2pDestination?: Buffer
i2pDestinationHash?: string
i2pConnectable: boolean = false
```

#### Instance Methods

```typescript
constructor(config: ValidatedConfig)
```

### interfaces/UDPInterface.ts

### UDPInterface

#### Static Readonly Properties

```typescript
static readonly BITRATE_GUESS = 10 * 1000 * 1000
static readonly DEFAULT_IFAC_SIZE = 16
static readonly HW_MTU = 1064
```

#### Instance Properties

```typescript
socket: dgram.Socket | undefined = undefined
bindAddress: string = '0.0.0.0'
bindPort: number
forwardAddress: string = '255.255.255.255'
forwardPort: number
```

#### Instance Methods

```typescript
constructor(configuration: any)
```

### interfaces/LocalInterface.ts

### LocalClientInterface

#### Instance Properties

```typescript
targetHost: string
targetPort: number
```

#### Instance Methods

```typescript
constructor(reticulum: Reticulum, shared_instance_port?: number)
disconnect(): void
```

### LocalServerInterface

#### Instance Properties

```typescript
listenIp: string
listenPort: number
```

#### Instance Methods

```typescript
constructor(reticulum: Reticulum, listenPort: number)
```

### interfaces/AutoInterface.ts

### AutoInterface

#### Static Readonly Properties

```typescript
static readonly BITRATE_GUESS = 10 * 1000 * 1000
static readonly DEFAULT_IFAC_SIZE = 16
static readonly PEERING_TIMEOUT = 7.5
static readonly DEFAULT_DISCOVERY_PORT = 29716
static readonly DEFAULT_DATA_PORT = 42671
static readonly DEFAULT_GROUP_ID = "reticulum"
static readonly DARWIN_IGNORE_IFS = ["en5", "awdl0", "llw0", "en7", "utun0"]
static readonly ALL_IGNORE_IFS = ["lo", "lo0", "tun0"]
```

#### Instance Methods

```typescript
constructor(configuration: any)
```

### interfaces/SerialInterface.ts

### SerialInterface

#### Static Readonly Properties

```typescript
static readonly HW_MTU = 564
static readonly DEFAULT_IFAC_SIZE = 16
```

#### Instance Methods

```typescript
constructor(configuration: any)
```

### interfaces/KISSInterface.ts

### KISSInterface

#### Static Readonly Properties

```typescript
static readonly BITRATE_GUESS = 1200
static readonly HW_MTU = 564
static readonly DEFAULT_IFAC_SIZE = 16
```

#### Instance Methods

```typescript
constructor(configuration: any)
```

### interfaces/AX25KISSInterface.ts

### AX25KISSInterface

#### Static Readonly Properties

```typescript
static readonly BITRATE_GUESS = 1200
static readonly HW_MTU = 564
static readonly DEFAULT_IFAC_SIZE = 16
```

#### Instance Methods

```typescript
constructor(configuration: any)
```

### interfaces/RNodeInterface.ts

### RNodeInterface

#### Static Readonly Properties

```typescript
static readonly BITRATE_GUESS = 1200
static readonly HW_MTU = 508
static readonly DEFAULT_IFAC_SIZE = 16
```

#### Instance Methods

```typescript
constructor(configuration: any)
```

### interfaces/I2PInterface.ts

### I2PInterface

#### Static Readonly Properties

```typescript
static readonly HW_MTU = 1064
static readonly BITRATE_GUESS = 256 * 1000
static readonly DEFAULT_IFAC_SIZE = 16
```

#### Instance Methods

```typescript
constructor(config: ValidatedConfig)
```

### interfaces/PipeInterface.ts

### PipeInterface

#### Static Readonly Properties

```typescript
static readonly HW_MTU = 564
static readonly BITRATE_GUESS = 256 * 1000
static readonly DEFAULT_IFAC_SIZE = 16
```

#### Instance Methods

```typescript
constructor(configuration: any)
```

---

## vendor/config_object.ts

### ConfigObj

#### Instance Methods

```typescript
constructor()
get(key: string): ConfigValue | undefined
set(key: string, value: ConfigValue): void
section(name: string): ConfigObj | undefined
forEach(callback: (value: ConfigValue, key: string) => void): void
toObject(): { [key: string]: any }
```

#### Functions

```typescript
function parseConfig(source: string): ConfigObj
function booleanFrom(value: string | undefined): boolean
```

---

*This API documentation was automatically generated from the TypeScript source files in the Reticulum TypeScript implementation.*
