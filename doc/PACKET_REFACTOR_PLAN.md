# Packet Architecture Refactoring Plan

## Problem Statement

The current Packet implementation has architectural issues stemming from complex type detection and optional property navigation:

1. **Guesswork Logic**: Complex constructor logic tries to detect whether the input is a Link, Destination, or ProofDestination using duck-typing (`'status' in destination && 'initiator' in destination`)
2. **Multiple Optional Properties**: Three optional properties (`destination?`, `link?`, `proofDestination?`) create ambiguity
3. **Repeated Navigation**: Helper methods like `getDestinationHash()` and `getDestinationType()` repeatedly access these optional objects
4. **Downstream Issues**: PacketReceipt navigates through optional Destination reference just to access the hash

## Current Usage Analysis

### What Packet Actually Uses From Each Object:

**From ALL (Destination/Link/ProofDestination):**
- `.hash` → for headers, routing, hashing
- `.type` → for packet flags and routing decisions
- `.mtu` → for packet size validation

**From Link (operational methods):**
- `.linkId` → for LRPROOF context headers
- `.status` → to check if link is closed before sending
- `.lastOutbound`, `.tx`, `.txbytes` → for statistics
- `.encrypt()`, `.provePacket()` → encryption and proof methods
- `.rtt`, `.trafficTimeoutFactor` → timeout calculations

**From Destination (operational methods):**
- `.identity` → for `.encrypt()`, `.prove()`, `.validate()` methods
- `.hash` → timeout calculations in PacketReceipt

**From ProofDestination:**
- `.hash` → for LRPROOF context

## Proposed Architecture

### Phase 1: Extract Core Properties (Immediate Impact)

Make essential properties first-class properties of Packet, set once in constructor:

```typescript
class Packet {
  // ALWAYS available - core packet properties
  destinationHash: Buffer;           // Already exists, ensure always set
  destinationType: DestinationType;  // Already exists, ensure always set  
  mtu: number;                       // Move from MTU property, make non-optional
  linkId?: Buffer;                   // For link packets, set in constructor
  
  // Remove these helper methods (no longer needed):
  // - getDestinationHash()
  // - getDestinationType()
}
```

### Phase 2: Simplify Operational References

Keep only what's needed for operations (encrypt/decrypt/prove):

```typescript
class Packet {
  // Operational references - private, only for method calls
  private encryptor?: Destination | Link;      // For encrypt() operations
  private prover?: Destination | Link;         // For prove() operations  
  private linkReference?: Link;                // For link-specific operations (stats, status)
  
  // Remove these from public API:
  // destination?: Destination;
  // link?: Link;
  // proofDestination?: ProofDestination;
}
```

### Phase 3: Refactor Constructor

Remove guesswork, make caller specify what they're passing:

**Option A: Separate constructors/factory methods**
```typescript
static createFromDestination(dest: Destination, data: Buffer, ...): Packet {
  const packet = new Packet();
  packet.destinationHash = dest.hash;
  packet.destinationType = dest.type;
  packet.mtu = dest.mtu ?? MTU;
  packet.encryptor = dest;
  packet.prover = dest;
  // ...
  return packet;
}

static createFromLink(link: Link, data: Buffer, ...): Packet {
  const packet = new Packet();
  packet.destinationHash = link.hash;
  packet.destinationType = DestinationType.LINK;
  packet.mtu = link.mtu ?? MTU;
  packet.linkId = link.linkId;
  packet.encryptor = link;
  packet.prover = link;
  packet.linkReference = link;
  // ...
  return packet;
}
```

**Option B: Explicit parameters (simpler migration)**
```typescript
constructor(
  destinationHash: Buffer,
  destinationType: DestinationType,
  data: Buffer,
  options: {
    mtu?: number,
    linkId?: Buffer,
    encryptor?: Destination | Link,
    prover?: Destination | Link,
    linkReference?: Link,
    packet_type?: PacketType,
    context?: PacketContext,
    // ... other options
  }
)
```

**Option C: Keep existing API, clean up internals (easiest migration)**
```typescript
constructor(
  destinationOrLink: Destination | Link | ProofDestination | undefined,
  data: Buffer,
  // ... existing parameters
) {
  if (destinationOrLink) {
    // Extract immediately, no guesswork needed
    this.destinationHash = destinationOrLink.hash;
    this.destinationType = destinationOrLink.type;
    this.mtu = destinationOrLink.mtu ?? MTU;
    
    // Set operational references based on what operations are supported
    if ('encrypt' in destinationOrLink) {
      this.encryptor = destinationOrLink;
    }
    if ('prove' in destinationOrLink || 'provePacket' in destinationOrLink) {
      this.prover = destinationOrLink;
    }
    if ('linkId' in destinationOrLink) {
      this.linkId = destinationOrLink.linkId;
      this.linkReference = destinationOrLink as Link;
    }
  }
  // No more guesswork about which property to set!
}
```

### Phase 4: Update PacketReceipt

Similarly clean up PacketReceipt:

```typescript
class PacketReceipt {
  // Core properties - always available
  hash: Buffer;
  truncatedHash: Buffer;
  destinationHash: Buffer;          // Already added
  destinationType: DestinationType; // NEW - add this
  
  // Operational references - for callbacks and proof validation
  private prover?: Destination | Link;  // For proof validation
  private linkReference?: Link;         // For timeout calculations
  
  // Remove from public API:
  // destination?: Destination;
  // link?: Link;
  
  constructor(packet: Packet) {
    this.hash = packet.getHash();
    this.truncatedHash = packet.getTruncatedHash();
    this.destinationHash = packet.destinationHash;
    this.destinationType = packet.destinationType;
    
    // Set operational references
    this.prover = packet.prover;
    this.linkReference = packet.linkReference;
    
    // Calculate timeout based on what we have
    if (this.linkReference) {
      this.timeout = Math.max(
        (this.linkReference.rtt ?? 0) * this.linkReference.trafficTimeoutFactor,
        5 / 1000
      );
    } else {
      this.timeout = Reticulum.DEFAULT_PER_HOP_TIMEOUT +
        Packet.TIMEOUT_PER_HOP * Transport.getInstance().hopsTo(this.destinationHash);
      // Update async...
    }
  }
}
```

## Migration Strategy

### Step 1: Add New Properties (Non-Breaking)
- Add explicit properties to Packet
- Keep existing properties for backward compatibility
- Update constructor to populate both old and new properties

### Step 2: Update Internal Usage (Non-Breaking)
- Update all internal Packet methods to use new properties
- Update PacketReceipt to use new properties
- Keep old properties populated for external code

### Step 3: Update Examples and Tests (Non-Breaking)
- Update all examples to use new properties
- Update tests to verify new properties
- Document migration path

### Step 4: Deprecation Period (Breaking Change Warning)
- Mark old properties as deprecated in JSDoc
- Add console warnings when old properties are accessed
- Update documentation

### Step 5: Remove Old Properties (Breaking Change)
- Remove deprecated properties
- Remove guesswork logic
- Clean up type definitions

## Benefits

1. **Clarity**: No more guessing about object types
2. **Reliability**: Properties always available, no optional chaining needed
3. **Performance**: Properties extracted once, not repeatedly accessed
4. **Maintainability**: Simpler code, easier to understand and modify
5. **Type Safety**: Better TypeScript support, fewer runtime checks

## Affected Files

- `src/Packet.ts` - Main refactoring
- `src/examples/Echo.ts` - Already updated to use `receipt.destinationHash`
- `src/examples/Ratchets.ts` - Already updated to use `receipt.destinationHash`
- `src/examples/Request.ts` - May need updates
- `src/Transport.ts` - May reference packet properties
- `src/Link.ts` - Creates packets, may need updates
- `src/Destination.ts` - Creates packets, may need updates
- `test/*.test.ts` - Update tests

## Recommended Approach

**Start with Option C (Keep existing API, clean up internals)** because:
1. Minimal breaking changes
2. Can be done incrementally
3. Existing code continues to work
4. Can migrate to Option A later if desired

## Next Steps

1. ✅ Add `destinationHash` to PacketReceipt (DONE - Phase 1)
2. ✅ Add `destinationType` to PacketReceipt (DONE - Phase 1)
3. ✅ Refactor Packet constructor to extract properties immediately (DONE - Phase 1)
4. ✅ Add operational references (encryptor, prover, linkReference) (DONE - Phase 2)
5. ✅ Update all internal usage to use operational references (DONE - Phase 2)
6. ✅ Add getter methods for operational references (DONE - Phase 2)
7. ✅ Mark old properties as deprecated (DONE - Phase 2)
8. Update Transport and other classes that create packets
9. Update all examples to demonstrate best practices
10. Update tests to verify new properties
11. Document changes and migration path

## Phase 1 & 2 Complete Summary

✅ **Phase 1 Completed:**
- Added `destinationHash` and `destinationType` as first-class properties of Packet
- Properties are now extracted once in constructor, not repeatedly accessed
- Helper methods `getDestinationHash()` and `getDestinationType()` now deprecated (just return stored values)
- PacketReceipt also has `destinationHash` and `destinationType` properties
- All internal code uses direct property access

✅ **Phase 2 Completed:**
- Added protected operational references: `encryptor`, `prover`, `linkReference`
- These are set once in constructor based on what operations the object supports
- All internal methods updated to use operational references instead of navigating through optional properties
- Old properties (`destination`, `link`, `proofDestination`) marked as `@deprecated` but kept for backward compatibility
- Added getter methods (`getProver()`, `getLinkReference()`) for controlled access
- PacketReceipt updated to use operational references via getters
- No more complex type checking or optional chaining in operational code
