/**
 * AX.25 Protocol Middleware
 * 
 * Handles AX.25 packet protocol layer on top of KISS framing:
 * - Callsign encoding/decoding
 * - Address fields (source, destination, digipeaters)
 * - Control and PID fields
 * - Frame check sequence (FCS)
 */

import { ProtocolMiddleware } from './FramingMiddleware';

export interface AX25Address {
  callsign: string;
  ssid: number;
}

export interface AX25Packet {
  destination: AX25Address;
  source: AX25Address;
  digipeaters: AX25Address[];
  control: number;
  pid: number;
  info: Buffer;
}

export class AX25Protocol implements ProtocolMiddleware {
  static readonly HEADER_SIZE = 16; // Minimum header without digipeaters

  /**
   * Encode callsign to AX.25 format (7 bytes)
   */
  private encodeCallsign(address: AX25Address, isLast: boolean): Buffer {
    const bytes = Buffer.alloc(7);
    
    // Pad or truncate callsign to 6 chars
    const call = address.callsign.padEnd(6, ' ').substring(0, 6);
    
    // Encode callsign (shift left by 1)
    for (let i = 0; i < 6; i++) {
      bytes[i] = call.charCodeAt(i) << 1;
    }
    
    // SSID byte: (SSID << 1) | (isLast ? 1 : 0)
    bytes[6] = ((address.ssid & 0x0F) << 1) | (isLast ? 1 : 0);
    
    return bytes;
  }

  /**
   * Decode callsign from AX.25 format
   */
  private decodeCallsign(bytes: Buffer, offset: number): { address: AX25Address; isLast: boolean } {
    const callsignBytes = bytes.subarray(offset, offset + 6);
    const callsign = Array.from(callsignBytes)
      .map(b => String.fromCharCode(b >> 1))
      .join('')
      .trim();
    
    const ssidByte = bytes[offset + 6];
    const ssid = (ssidByte >> 1) & 0x0F;
    const isLast = (ssidByte & 0x01) === 1;
    
    return {
      address: { callsign, ssid },
      isLast
    };
  }

  /**
   * Encode AX.25 packet
   */
  encode(packet: AX25Packet): Buffer {
    const parts: Buffer[] = [];
    
    // Destination address (not last)
    parts.push(this.encodeCallsign(packet.destination, false));
    
    // Source address (last if no digipeaters)
    const hasDigis = packet.digipeaters && packet.digipeaters.length > 0;
    parts.push(this.encodeCallsign(packet.source, !hasDigis));
    
    // Digipeater addresses
    if (hasDigis) {
      packet.digipeaters.forEach((digi, idx) => {
        const isLast = idx === packet.digipeaters.length - 1;
        parts.push(this.encodeCallsign(digi, isLast));
      });
    }
    
    // Control field
    parts.push(Buffer.from([packet.control]));
    
    // PID field
    parts.push(Buffer.from([packet.pid]));
    
    // Information field
    if (packet.info && packet.info.length > 0) {
      parts.push(packet.info);
    }
    
    return Buffer.concat(parts);
  }

  /**
   * Decode AX.25 packet
   */
  decode(data: Buffer): AX25Packet | null {
    if (data.length < AX25Protocol.HEADER_SIZE) {
      return null;
    }
    
    let offset = 0;
    
    // Decode destination
    const dest = this.decodeCallsign(data, offset);
    offset += 7;
    
    // Decode source
    const src = this.decodeCallsign(data, offset);
    offset += 7;
    
    // Decode digipeaters
    const digipeaters: AX25Address[] = [];
    let isLast = src.isLast;
    
    while (!isLast && offset + 7 <= data.length) {
      const digi = this.decodeCallsign(data, offset);
      digipeaters.push(digi.address);
      isLast = digi.isLast;
      offset += 7;
    }
    
    // Control field
    if (offset >= data.length) return null;
    const control = data[offset++];
    
    // PID field
    if (offset >= data.length) return null;
    const pid = data[offset++];
    
    // Information field (rest of packet)
    const info = data.subarray(offset);
    
    return {
      destination: dest.address,
      source: src.address,
      digipeaters,
      control,
      pid,
      info
    };
  }
}
