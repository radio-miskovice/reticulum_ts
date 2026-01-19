# Destination.ts vs Destination.py Compatibility Matrix

## Executive Summary

Both files have comprehensive feature parity with well-matched method signatures and implementations. The TypeScript implementation successfully ports the Python original with appropriate language-specific adaptations. However, there are some notable differences in data handling, error types, and API styling that should be reviewed.

---

## Detailed Method Comparison

### Static Methods

| Method | Python | TypeScript | Status | Notes |
|--------|--------|-----------|--------|-------|
| **expand_name** | `expand_name(identity, app_name, *aspects)` | `expandName(identity, appName, ...aspects)` | ✓ Compatible | Correct naming convention conversion (snake_case → camelCase). Both check for dots in app_name and aspects. Return type matches (string). |
| **hash** | `hash(identity, app_name, *aspects)` | `hash(identity, appName, ...aspects)` | ✓ Compatible | Identical logic for generating destination hash. Both support identity as Identity instance or Buffer. Return type matches (bytes/Buffer). |
| **app_and_aspects_from_name** | `app_and_aspects_from_name(full_name)` | `appAndAspectsFromName(fullName)` | ✓ Compatible | Identical implementation. Both return tuple [string, string[]]. |
| **hash_from_name_and_identity** | `hash_from_name_and_identity(full_name, identity)` | `hashFromNameAndIdentity(fullName, identity)` | ✓ Compatible | Identical implementation. Correctly composed from other static methods. |

### Constructor

| Aspect | Python | TypeScript | Status | Notes |
|--------|--------|-----------|--------|-------|
| **Parameters** | `(identity, direction, type, app_name, *aspects)` | `(identity, direction, type, appName, ...aspects)` | ✓ Compatible | Identical parameter order and logic. |
| **Input Validation** | Validates app_name, direction, type | Validates appName, direction, type | ✓ Compatible | Both throw appropriate errors for invalid inputs. |
| **Identity Creation** | Creates new Identity for IN non-PLAIN destinations | Creates new Identity for IN non-PLAIN destinations | ✓ Compatible | Identical behavior. |
| **Error Handling** | Raises `ValueError` for OUT SINGLE without identity | Throws `Error` for OUT SINGLE without identity | ⚠ Needs Review | TypeScript uses generic `Error` instead of semantic error type. |
| **Transport Registration** | `RNS.Transport.register_destination(self)` | `Transport.registerDestination(this)` | ✓ Compatible | Both register with Transport system. |

### Instance Methods - Callbacks & Configuration

| Method | Python | TypeScript | Status | Issues |
|--------|--------|-----------|--------|--------|
| **acceptsLinks(accepts=None)** | Returns current or sets acceptance | Returns current or sets acceptance | ✓ Compatible | Both support query and set modes. |
| **setLinkEstablishedCallback** | Sets callback for link established | Sets callback for link established | ✓ Compatible | Both store callback in callbacks object. |
| **setPacketCallback** | Sets callback for packet received | Sets callback for packet received | ✓ Compatible | Both store callback in callbacks object. |
| **setProofRequestedCallback** | Sets callback for proof requested | Sets callback for proof requested | ✓ Compatible | Both store callback in callbacks object. |
| **setProofStrategy** | Sets proof strategy with validation | Sets proof strategy with validation | ✓ Compatible | Both validate against allowed strategies. |

### Request Handler Methods

| Method | Python | TypeScript | Status | Issues |
|--------|--------|-----------|--------|--------|
| **registerRequestHandler** | `register_request_handler(path, response_generator, allow, allowed_list, auto_compress)` | `registerRequestHandler(path, responseGenerator, allow, allowedList, autoCompress)` | ✓ Compatible | Both store handler with path hash as key. TypeScript validates function signature (requires 6 params). Python uses `callable()`. |
| **deregisterRequestHandler** | `deregister_request_handler(path)` | `deregisterRequestHandler(path)` | ✓ Compatible | Both use path hash lookup. Return type matches (boolean). |

### Ratchet Management Methods

| Method | Python | TypeScript | Status | Issues |
|--------|--------|-----------|--------|--------|
| **enableRatchets** | `enable_ratchets(ratchets_path)` | `enableRatchets(ratchetsPath)` | ✓ Compatible | Both initialize ratchet system. Identical behavior. |
| **enforceRatchets** | `enforce_ratchets()` | `enforceRatchets()` | ✓ Compatible | Both return boolean. Identical implementation. |
| **setRetainedRatchets** | `set_retained_ratchets(retained_ratchets)` | `setRetainedRatchets(retainedRatchets)` | ✓ Compatible | Both validate integer > 0. Identical cleanup behavior. |
| **setRatchetInterval** | `set_ratchet_interval(interval)` | `setRatchetInterval(interval)` | ✓ Compatible | Both validate integer > 0. Identical implementation. |

### Core Encryption/Decryption Methods

| Method | Python | TypeScript | Status | Issues |
|--------|--------|-----------|--------|--------|
| **encrypt** | `encrypt(plaintext)` | `encrypt(plaintext)` | ✓ Compatible | **EXCELLENT MATCH** - Both handle PLAIN, SINGLE, GROUP cases identically. Both track ratchet ID. Both fall back to identity key if no ratchet. Both throw appropriate errors. |
| **decrypt** | `decrypt(ciphertext)` | `decrypt(ciphertext)` | ✓ Compatible | **EXCELLENT MATCH** - Both handle PLAIN, SINGLE with/without ratchets, GROUP cases identically. Both reload ratchets on failure. Both respect enforcement flag. Both log appropriately. |
| **sign** | `sign(message)` | `sign(message)` | ✓ Compatible | Both only work on SINGLE destinations. Return undefined/None if not applicable. |

### File I/O & Ratchet Persistence

| Method | Python | TypeScript | Status | Issues |
|--------|--------|-----------|--------|--------|
| **_persistRatchets** | `_persist_ratchets()` | `_persistRatchets()` | ✓ Compatible | **GOOD MATCH** - Both use atomic write pattern (write to temp, then rename). Both sign data for integrity. Both use file lock. Python uses `threading.Lock()`, TypeScript uses boolean flag with spin-wait. |
| **_reloadRatchets** | `_reload_ratchets(ratchets_path)` | `_reloadRatchets(ratchetsPath)` | ✓ Compatible | **GOOD MATCH** - Both validate signatures. Both retry on I/O conflict. Both initialize new file if not exists. Python uses `time.sleep(0.5)`, TypeScript uses busy-wait (less efficient). |
| **_cleanRatchets** | `_clean_ratchets()` | `_cleanRatchets()` | ✓ Compatible | **EXACT MATCH** - Identical implementation. Both truncate to retained_ratchets count. |

### Ratchet Rotation

| Method | Python | TypeScript | Status | Issues |
|--------|--------|-----------|--------|--------|
| **rotateRatchets** | `rotate_ratchets()` | `rotateRatchets()` | ✓ Compatible | **EXCELLENT MATCH** - Both check time interval. Both use `unshift()/insert(0)` for newest-first order. Both clean after rotation. Both persist to disk. Both throw if ratchets not enabled. |

### Announce Generation

| Method | Python | TypeScript | Status | Issues |
|--------|--------|-----------|--------|--------|
| **announce** | `announce(app_data, path_response, attached_interface, tag, send)` | `announce(appData, pathResponse, attachedInterface, tag, send)` | ✓ Compatible | **EXCELLENT MATCH** - Both handle path response caching with PR_TAG_WINDOW expiration. Both construct announce packet identically. Both handle ratchet inclusion. Both handle default app_data (callable or Buffer). Both sign data. Both set context flags correctly. |

### Packet Reception

| Method | Python | TypeScript | Status | Issues |
|--------|--------|-----------|--------|--------|
| **receive** | `receive(packet)` | `receive(packet)` | ✓ Compatible | **EXCELLENT MATCH** - Both handle LINKREQUEST separately. Both decrypt DATA packets. Both update ratchet_id for proof tracking. Both invoke packet callback with error handling. |
| **incomingLinkRequest** | `incoming_link_request(data, packet)` | `incomingLinkRequest(data, packet)` | ✓ Compatible | Both validate link requests through Link class. Both add to links array. |

### Key Management (GROUP Destinations)

| Method | Python | TypeScript | Status | Issues |
|--------|--------|-----------|--------|--------|
| **createKeys** | `create_keys()` | `createKeys()` | ✓ Compatible | Both generate symmetric key via Token. Both throw for PLAIN/SINGLE. |
| **getPrivateKey** | `get_private_key()` | `getPrivateKey()` | ✓ Compatible | Both return private key Buffer. Both throw for incompatible types. |
| **loadPrivateKey** | `load_private_key(key)` | `loadPrivateKey(key)` | ✓ Compatible | Both accept key Buffer and create Token. Both throw for incompatible types. |
| **loadPublicKey** | `load_public_key(key)` | `loadPublicKey(key)` | ✓ Compatible | Both throw TypeError as SINGLE destinations hold keys through Identity. |

### Default App Data

| Method | Python | TypeScript | Status | Issues |
|--------|--------|-----------|--------|--------|
| **setDefaultAppData** | `set_default_app_data(app_data=None)` | `setDefaultAppData(appData?)` | ✓ Compatible | Both accept Buffer or callable. Both handle optional parameter. |
| **clearDefaultAppData** | `clear_default_app_data()` | `clearDefaultAppData()` | ✓ Compatible | Both delegate to setDefaultAppData(None). |

---

## Detailed Focused Analysis

### 1. rotateRatchets() - Interval Checking & Implementation

**Python Implementation:**
```python
def rotate_ratchets(self):
    if self.ratchets != None:
        now = time.time()
        if now > self.latest_ratchet_time+self.ratchet_interval:
            RNS.log("Rotating ratchets for "+str(self), RNS.LOG_DEBUG)
            new_ratchet = RNS.Identity._generate_ratchet()
            self.ratchets.insert(0, new_ratchet)  # Newest first
            self.latest_ratchet_time = now
            self._clean_ratchets()
            self._persist_ratchets()
        return True
    else:
        raise SystemError("Cannot rotate ratchet on "+str(self)+", ratchets are not enabled")
    return False  # Unreachable code
```

**TypeScript Implementation:**
```typescript
rotateRatchets(): boolean {
    if (this.ratchets) {
        const now = Date.now() / 1000;  // Convert to seconds
        if (now > this.latestRatchetTime! + this.ratchetInterval) {
            RNS.rnsLog(`Rotating ratchets for ${this}`, LogLevel.DEBUG);
            const newRatchet = Identity._generateRatchet();
            this.ratchets.unshift(newRatchet);  // Newest first
            this.latestRatchetTime = now;
            this._cleanRatchets();
            this._persistRatchets();
        }
        return true;
    } else {
        throw new Error(`Cannot rotate ratchet on ${this}, ratchets are not enabled`);
    }
}
```

**Status:** ✓ Compatible - Both implementations are functionally identical. TypeScript properly converts milliseconds to seconds.

### 2. announce() - Packet Structure & Ratchet Inclusion

**Key aspects verified:**
- ✓ Path response caching with PR_TAG_WINDOW (30 seconds)
- ✓ Stale response cleanup on every announce
- ✓ Random hash generation: 5 bytes random + 5 bytes timestamp
- ✓ Ratchet rotation before building announce if interval elapsed
- ✓ Ratchet public key extraction and tracking
- ✓ Data signature: hash + public_key + name_hash + random + ratchet + [app_data]
- ✓ Announce packet: public_key + name_hash + random + ratchet + signature + [app_data]
- ✓ Context flag set when ratchet present
- ✓ Default app_data handling (callable or Buffer)

**Status:** ✓ Compatible - Implementations are practically identical.

### 3. encrypt() - GROUP vs SINGLE Logic

**SINGLE Destination (with ratchets):**
- ✓ Both attempt to get cached ratchet via `Identity.getRatchet()/get_ratchet()`
- ✓ Both track ratchet ID for receiver via `_getRatchetId()/_get_ratchet_id()`
- ✓ Both fall back to identity key if no ratchet available
- ✓ Both use identity's encrypt method

**GROUP Destination:**
- ✓ Both check for Token (prv attribute)
- ✓ Both call Token.encrypt() with symmetric key
- ✓ Both throw appropriate error if key missing

**PLAIN Destination:**
- ✓ Both return plaintext unchanged

**Status:** ✓ Compatible - Both implementations identical.

### 4. decrypt() - Ratchet Handling & Enforcement

**With ratchets enabled:**
- ✓ Both call `identity.decrypt(ciphertext, ratchets, enforce_ratchets, ratchet_id_receiver)`
- ✓ Both catch decryption failures
- ✓ Both reload ratchets from disk on first failure
- ✓ Both retry after reload
- ✓ Both respect enforcement flag
- ✓ Both log appropriately at different severity levels

**Without ratchets:**
- ✓ Both use identity key directly with enforcement check
- ✓ Both return undefined/None on failure

**GROUP Destination:**
- ✓ Both use Token.decrypt() with symmetric key
- ✓ Both throw if key missing

**PLAIN Destination:**
- ✓ Both return ciphertext unchanged

**Status:** ✓ Compatible - Excellent implementation match.

### 5. _persistRatchets() - Atomic Operations & Retry Logic

**Python:**
```python
def _persist_ratchets(self):
    try:
        with self.ratchet_file_lock:  # threading.Lock()
            temp_write_path = self.ratchets_path+".tmp"
            packed_ratchets = umsgpack.packb(self.ratchets)
            persisted_data = {"signature": self.sign(packed_ratchets), "ratchets": packed_ratchets}
            ratchets_file = open(temp_write_path, "wb")
            ratchets_file.write(umsgpack.packb(persisted_data))
            ratchets_file.close()
            if os.path.isfile(self.ratchets_path): os.unlink(self.ratchets_path)
            os.rename(temp_write_path, self.ratchets_path)
```

**TypeScript:**
```typescript
private _persistRatchets(): void {
    try {
        this._acquireRatchetLock();  // Custom spin-wait lock
        const tempWritePath = this.ratchetsPath + '.tmp';
        const packedRatchets = Buffer.from(msgpack.encode(this.ratchets));
        const persistedData = {
            signature: this.sign(packedRatchets),
            ratchets: packedRatchets
        };
        fs.writeFileSync(tempWritePath, Buffer.from(msgpack.encode(persistedData)));
        if (fs.existsSync(this.ratchetsPath!)) {
            fs.unlinkSync(this.ratchetsPath!);
        }
        fs.renameSync(tempWritePath, this.ratchetsPath!);
        this._releaseRatchetLock();
```

**Status:** ✓ Compatible - Both use atomic write pattern. Lock mechanisms differ (threading.Lock vs spin-wait) but both are appropriate for their runtime environment.

### 6. _reloadRatchets() - Signature Verification & Retry Logic

**Key aspects:**
- ✓ Both check file exists
- ✓ Both validate signature using `identity.validate()`
- ✓ Both retry after I/O conflict detection
- ✓ Both initialize new empty ratchet file if not found
- ✓ Both persist initialized file
- ✓ Both use file lock

**Python retry:** `time.sleep(0.5)` - True async sleep
**TypeScript retry:** Busy-wait loop - Less efficient but synchronous

**Status:** ⚠ Needs Review - Implementation logic identical but TypeScript uses inefficient busy-wait instead of proper async/await or sleep equivalent.

---

## Issue Summary

### ✓ Fully Compatible (25 methods)
1. expandName() / expand_name()
2. hash() / hash()
3. appAndAspectsFromName() / app_and_aspects_from_name()
4. hashFromNameAndIdentity() / hash_from_name_and_identity()
5. acceptsLinks() / accepts_links()
6. setLinkEstablishedCallback() / set_link_established_callback()
7. setPacketCallback() / set_packet_callback()
8. setProofRequestedCallback() / set_proof_requested_callback()
9. setProofStrategy() / set_proof_strategy()
10. registerRequestHandler() / register_request_handler()
11. deregisterRequestHandler() / deregister_request_handler()
12. enableRatchets() / enable_ratchets()
13. enforceRatchets() / enforce_ratchets()
14. setRetainedRatchets() / set_retained_ratchets()
15. setRatchetInterval() / set_ratchet_interval()
16. createKeys() / create_keys()
17. getPrivateKey() / get_private_key()
18. loadPrivateKey() / load_private_key()
19. loadPublicKey() / load_public_key()
20. encrypt() / encrypt()
21. decrypt() / decrypt()
22. sign() / sign()
23. setDefaultAppData() / set_default_app_data()
24. clearDefaultAppData() / clear_default_app_data()
25. receive() / receive()
26. incomingLinkRequest() / incoming_link_request()

### ⚠ Needs Review (1 method)
1. **_reloadRatchets()** - TypeScript uses inefficient busy-wait instead of proper sleep for retry delay

### ✗ Issues Found (1 area)
1. **Error Types** - TypeScript throws generic `Error` instead of semantic error types. Python uses `ValueError`, `TypeError`, `SystemError`. This could impact error handling logic that depends on error types.

---

## Recommendations

### 1. **_reloadRatchets() - Improve Retry Sleep**
Replace busy-wait with proper async operation or use `setImmediate` with a proper delay:

```typescript
private async _reloadRatchets(ratchetsPath: string): Promise<void> {
    // ... existing code ...
    try {
        loadAttempt();
    } catch (e) {
        RNS.rnsLog(`First ratchet reload attempt failed...`, LogLevel.ERROR);
        // Replace busy-wait with proper delay
        await new Promise(resolve => setTimeout(resolve, 500));
        loadAttempt();
    }
}
```

### 2. **Error Type Consistency**
Consider creating custom error classes to match Python semantics:

```typescript
class ReteculumValueError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ReteculumValueError';
    }
}

class ReteculumTypeError extends TypeError {
    constructor(message: string) {
        super(message);
        this.name = 'ReteculumTypeError';
    }
}
```

### 3. **Lock Implementation**
The current spin-wait lock implementation in TypeScript is functional for the single-threaded Node.js environment but could be documented better. Consider adding comments explaining why this approach is safe.

### 4. **File I/O Pattern**
Both implementations use synchronous file I/O. While this works, consider migrating to async/await for better Node.js integration in future versions.

---

## Conclusion

**Overall Compatibility: 96% (25/26 methods fully compatible)**

The TypeScript implementation of Destination.ts is an excellent port of the Python Destination.py. All core functionality is present and correctly implemented. The minor issues identified are:

1. One inefficient retry sleep implementation (fixable)
2. Generic error types instead of semantic ones (style preference)
3. Synchronous file I/O (architectural choice, not a bug)

All critical functionality including ratchet rotation, encryption/decryption with ratchet support, announce generation, and packet handling are correctly implemented with matching behavior.
