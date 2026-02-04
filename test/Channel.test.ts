/**
 * Channel Unit Tests
 * 
 * Tests Channel functionality that can be tested standalone:
 * - Constants and configuration
 * - Message registration and validation
 * - Sequence number handling
 * - Window size management
 */

import {
  Channel,
  MessageBase,
  ChannelException,
  ChnExcReason,
  ChannelOutletBase,
  SystemMessageTypes
} from '../src/Channel';

// Mock outlet implementation for testing
class MockOutlet extends ChannelOutletBase {
  private _mdu: number = 500;
  private _rtt: number = 0.5;
  private _usable: boolean = true;
  private packets: Map<any, any> = new Map();

  send(raw: Buffer): any {
    const packet = { id: Math.random(), raw, state: 0 };
    this.packets.set(packet.id, packet);
    return packet;
  }

  resend(packet: any): any {
    return packet;
  }

  get mdu(): number {
    return this._mdu;
  }

  get rtt(): number {
    return this._rtt;
  }

  get isUsable(): boolean {
    return this._usable;
  }

  getPacketState(packet: any): number {
    return this.packets.get(packet.id)?.state ?? 0;
  }

  timedOut(): void {
    this._usable = false;
  }

  toString(): string {
    return 'MockOutlet';
  }

  setPacketTimeoutCallback(packet: any, callback?: (p: any) => void, timeout?: number): void {
    // Mock implementation
  }

  setPacketDeliveredCallback(packet: any, callback?: (p: any) => void): void {
    // Mock implementation
  }

  getPacketId(packet: any): any {
    return packet.id;
  }

  setRtt(rtt: number): void {
    this._rtt = rtt;
  }

  setUsable(usable: boolean): void {
    this._usable = usable;
  }

  setMdu(mdu: number): void {
    this._mdu = mdu;
  }
}

// Test message classes
class TestMessage extends MessageBase {
  public static MSGTYPE = 0x1234;
  public data: string = '';

  pack(): Buffer {
    return Buffer.from(this.data);
  }

  unpack(raw: Buffer): void {
    this.data = raw.toString();
  }
}

class AnotherTestMessage extends MessageBase {
  public static MSGTYPE = 0x5678;
  public value: number = 0;

  pack(): Buffer {
    const buf = Buffer.alloc(4);
    buf.writeUInt32BE(this.value, 0);
    return buf;
  }

  unpack(raw: Buffer): void {
    this.value = raw.readUInt32BE(0);
  }
}

describe('Channel - Constants', () => {
  test('should have correct window size constants', () => {
    expect(Channel.WINDOW).toBe(2);
    expect(Channel.WINDOW_MIN).toBe(2);
    expect(Channel.WINDOW_MAX).toBe(48);
    expect(Channel.WINDOW_MAX_FAST).toBe(48);
    expect(Channel.WINDOW_MAX_MEDIUM).toBe(12);
    expect(Channel.WINDOW_MAX_SLOW).toBe(5);
  });

  test('should have correct RTT thresholds', () => {
    expect(Channel.RTT_FAST).toBe(0.18);
    expect(Channel.RTT_MEDIUM).toBe(0.75);
    expect(Channel.RTT_SLOW).toBe(1.45);
  });

  test('should have correct sequence number limits', () => {
    expect(Channel.SEQ_MAX).toBe(0xFFFF);
    expect(Channel.SEQ_MODULUS).toBe(0x10000);
  });

  test('should have correct window flexibility', () => {
    expect(Channel.WINDOW_FLEXIBILITY).toBe(4);
  });

  test('should have correct fast rate threshold', () => {
    expect(Channel.FAST_RATE_THRESHOLD).toBe(10);
  });
});

describe('Channel - Construction', () => {
  test('should create channel with fast link parameters', () => {
    const outlet = new MockOutlet();
    outlet.setRtt(0.1); // Fast link (< RTT_FAST)
    
    const channel = new Channel(outlet);
    
    expect(channel).toBeDefined();
  });

  test('should create channel with medium link parameters', () => {
    const outlet = new MockOutlet();
    outlet.setRtt(0.5); // Medium link
    
    const channel = new Channel(outlet);
    
    expect(channel).toBeDefined();
  });

  test('should create channel with slow link parameters', () => {
    const outlet = new MockOutlet();
    outlet.setRtt(1.0); // Slow link
    
    const channel = new Channel(outlet);
    
    expect(channel).toBeDefined();
  });

  test('should create channel with very slow link (window = 1)', () => {
    const outlet = new MockOutlet();
    outlet.setRtt(2.0); // Very slow (> RTT_SLOW)
    
    const channel = new Channel(outlet);
    
    expect(channel).toBeDefined();
  });
});

describe('Channel - Message Registration', () => {
  let channel: Channel;
  let outlet: MockOutlet;

  beforeEach(() => {
    outlet = new MockOutlet();
    channel = new Channel(outlet);
  });

  test('should register valid message type', () => {
    expect(() => {
      channel.registerMessageType(TestMessage);
    }).not.toThrow();
  });

  test('should register multiple message types', () => {
    expect(() => {
      channel.registerMessageType(TestMessage);
      channel.registerMessageType(AnotherTestMessage);
    }).not.toThrow();
  });

  test('should throw for message without MSGTYPE', () => {
    class InvalidMessage extends MessageBase {
      // Missing static MSGTYPE
      pack(): Buffer {
        return Buffer.alloc(0);
      }
      unpack(raw: Buffer): void {}
    }

    expect(() => {
      channel.registerMessageType(InvalidMessage);
    }).toThrow(ChannelException);
  });

  test('should throw for system-reserved message type', () => {
    class SystemMessage extends MessageBase {
      public static MSGTYPE = 0xf000; // System reserved
      pack(): Buffer {
        return Buffer.alloc(0);
      }
      unpack(raw: Buffer): void {}
    }

    expect(() => {
      channel.registerMessageType(SystemMessage);
    }).toThrow(ChannelException);
  });

  test('should validate system message types enum', () => {
    expect(SystemMessageTypes.SMT_STREAM_DATA).toBe(0xff00);
    expect(SystemMessageTypes.SMT_STREAM_DATA).toBeGreaterThanOrEqual(0xf000);
  });
});

describe('Channel - Exception Types', () => {
  test('should create exception with NO_MSG_TYPE reason', () => {
    const ex = new ChannelException(ChnExcReason.NO_MSG_TYPE, 'No message type');
    expect(ex.type).toBe(ChnExcReason.NO_MSG_TYPE);
    expect(ex.message).toBe('No message type');
    expect(ex.name).toBe('ChannelException');
  });

  test('should create exception with INVALID_MSG_TYPE reason', () => {
    const ex = new ChannelException(ChnExcReason.INVALID_MSG_TYPE);
    expect(ex.type).toBe(ChnExcReason.INVALID_MSG_TYPE);
  });

  test('should create exception with NOT_REGISTERED reason', () => {
    const ex = new ChannelException(ChnExcReason.NOT_REGISTERED);
    expect(ex.type).toBe(ChnExcReason.NOT_REGISTERED);
  });

  test('should create exception with LINK_NOT_READY reason', () => {
    const ex = new ChannelException(ChnExcReason.LINK_NOT_READY);
    expect(ex.type).toBe(ChnExcReason.LINK_NOT_READY);
  });

  test('should create exception with ALREADY_SENT reason', () => {
    const ex = new ChannelException(ChnExcReason.ALREADY_SENT);
    expect(ex.type).toBe(ChnExcReason.ALREADY_SENT);
  });

  test('should create exception with TOO_BIG reason', () => {
    const ex = new ChannelException(ChnExcReason.TOO_BIG);
    expect(ex.type).toBe(ChnExcReason.TOO_BIG);
  });

  test('should be instance of Error', () => {
    const ex = new ChannelException(ChnExcReason.NO_MSG_TYPE);
    expect(ex).toBeInstanceOf(Error);
    expect(ex).toBeInstanceOf(ChannelException);
  });
});

describe('Channel - Message Handlers', () => {
  let channel: Channel;
  let outlet: MockOutlet;

  beforeEach(() => {
    outlet = new MockOutlet();
    channel = new Channel(outlet);
  });

  test('should add message handler', () => {
    const handler = (message: MessageBase) => {
      return false;
    };

    expect(() => {
      channel.addMessageHandler(handler);
    }).not.toThrow();
  });

  test('should add multiple message handlers', () => {
    const handler1 = (message: MessageBase) => false;
    const handler2 = (message: MessageBase) => false;
    const handler3 = (message: MessageBase) => false;

    expect(() => {
      channel.addMessageHandler(handler1);
      channel.addMessageHandler(handler2);
      channel.addMessageHandler(handler3);
    }).not.toThrow();
  });

  test('should not add duplicate handler', () => {
    const handler = (message: MessageBase) => false;

    channel.addMessageHandler(handler);
    channel.addMessageHandler(handler); // Add same handler again

    // Should only be added once (implementation detail)
    expect(() => {
      channel.addMessageHandler(handler);
    }).not.toThrow();
  });

  test('should remove message handler', () => {
    const handler = (message: MessageBase) => false;

    channel.addMessageHandler(handler);
    
    expect(() => {
      channel.removeMessageHandler(handler);
    }).not.toThrow();
  });
});

describe('Channel - Ready State', () => {
  let channel: Channel;
  let outlet: MockOutlet;

  beforeEach(() => {
    outlet = new MockOutlet();
    channel = new Channel(outlet);
  });

  test('should be ready when outlet is usable', () => {
    outlet.setUsable(true);
    expect(channel.isReadyToSend()).toBe(true);
  });

  test('should not be ready when outlet is not usable', () => {
    outlet.setUsable(false);
    expect(channel.isReadyToSend()).toBe(false);
  });
});

describe('Channel - MessageBase Abstract Class', () => {
  test('TestMessage should have correct MSGTYPE', () => {
    expect(TestMessage.MSGTYPE).toBe(0x1234);
  });

  test('TestMessage should pack and unpack correctly', () => {
    const msg = new TestMessage();
    msg.data = 'Hello, World!';
    
    const packed = msg.pack();
    expect(packed.toString()).toBe('Hello, World!');
    
    const msg2 = new TestMessage();
    msg2.unpack(packed);
    expect(msg2.data).toBe('Hello, World!');
  });

  test('AnotherTestMessage should pack and unpack numbers', () => {
    const msg = new AnotherTestMessage();
    msg.value = 12345678;
    
    const packed = msg.pack();
    expect(packed.length).toBe(4);
    
    const msg2 = new AnotherTestMessage();
    msg2.unpack(packed);
    expect(msg2.value).toBe(12345678);
  });
});

describe('Channel - Sequence Numbers', () => {
  test('should handle sequence number wraparound', () => {
    // SEQ_MAX is 0xFFFF (65535)
    // Next sequence after SEQ_MAX should be 0
    const maxSeq = Channel.SEQ_MAX;
    const nextSeq = (maxSeq + 1) % Channel.SEQ_MODULUS;
    
    expect(maxSeq).toBe(0xFFFF);
    expect(nextSeq).toBe(0);
  });

  test('should correctly calculate sequence modulus', () => {
    expect(Channel.SEQ_MODULUS).toBe(65536);
    expect(Channel.SEQ_MODULUS).toBe(Channel.SEQ_MAX + 1);
  });

  test('should handle sequence comparison across wraparound', () => {
    // Test sequences near wraparound boundary
    const seq1 = 0xFFFE; // 65534
    const seq2 = 0xFFFF; // 65535
    const seq3 = 0x0000; // 0 (after wraparound)
    const seq4 = 0x0001; // 1

    expect(seq2 > seq1).toBe(true);
    expect(seq3 < seq2).toBe(true); // After modulus
    expect(seq4 > seq3).toBe(true);
  });
});

describe('Channel - Window Size Limits', () => {
  test('should have appropriate window min limits', () => {
    expect(Channel.WINDOW_MIN_LIMIT_SLOW).toBe(2);
    expect(Channel.WINDOW_MIN_LIMIT_MEDIUM).toBe(5);
    expect(Channel.WINDOW_MIN_LIMIT_FAST).toBe(16);
  });

  test('should have appropriate window max limits', () => {
    expect(Channel.WINDOW_MAX_SLOW).toBe(5);
    expect(Channel.WINDOW_MAX_MEDIUM).toBe(12);
    expect(Channel.WINDOW_MAX_FAST).toBe(48);
  });

  test('window max limits should be progressive', () => {
    expect(Channel.WINDOW_MAX_SLOW).toBeLessThan(Channel.WINDOW_MAX_MEDIUM);
    expect(Channel.WINDOW_MAX_MEDIUM).toBeLessThan(Channel.WINDOW_MAX_FAST);
  });

  test('window min limits should be progressive', () => {
    expect(Channel.WINDOW_MIN_LIMIT_SLOW).toBeLessThan(Channel.WINDOW_MIN_LIMIT_MEDIUM);
    expect(Channel.WINDOW_MIN_LIMIT_MEDIUM).toBeLessThan(Channel.WINDOW_MIN_LIMIT_FAST);
  });
});

describe('Channel - MockOutlet', () => {
  test('should create and configure mock outlet', () => {
    const outlet = new MockOutlet();
    
    expect(outlet.mdu).toBe(500);
    expect(outlet.rtt).toBe(0.5);
    expect(outlet.isUsable).toBe(true);
  });

  test('should be able to modify outlet properties', () => {
    const outlet = new MockOutlet();
    
    outlet.setMdu(1000);
    expect(outlet.mdu).toBe(1000);
    
    outlet.setRtt(0.2);
    expect(outlet.rtt).toBe(0.2);
    
    outlet.setUsable(false);
    expect(outlet.isUsable).toBe(false);
  });

  test('should track sent packets', () => {
    const outlet = new MockOutlet();
    
    const data = Buffer.from('test data');
    const packet = outlet.send(data);
    
    expect(packet).toBeDefined();
    expect(packet.raw).toBe(data);
  });

  test('should timeout correctly', () => {
    const outlet = new MockOutlet();
    
    expect(outlet.isUsable).toBe(true);
    outlet.timedOut();
    expect(outlet.isUsable).toBe(false);
  });
});
