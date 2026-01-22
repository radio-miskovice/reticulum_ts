# Interface Initialization Refactoring Plan

## Current Problems

### 1. Case-Sensitive Interface Type Lookup
**Location:** `Reticulum.ts` line 721

**Problem:**
```typescript
const interfaceSpecificSchema = InterfaceSchemas.get(interfaceType);
```
Map lookup is case-sensitive, but config files may have inconsistent casing.

**Solution:**
Normalize interface type to PascalCase before lookup:
```typescript
// Normalize to PascalCase (e.g., "rnodeinterface" -> "RNodeInterface")
const normalizedType = normalizeToPascalCase(interfaceType);
const interfaceSpecificSchema = InterfaceSchemas.get(normalizedType);
```

---

### 2. Async Constructor Anti-Pattern
**Location:** `RNodeInterface.ts` lines 306-326

**Problem:**
```typescript
constructor(config: ValidatedConfig) {
  super();
  // ... property setup ...
  this.openPort(); // ❌ Async method called synchronously
}
```

Consequences:
- Constructor returns before interface is ready
- Unhandled promise rejections
- No error propagation to caller
- Race conditions when accessing interface

**Solution:**
Separate construction from initialization:
```typescript
constructor(config: ValidatedConfig) {
  super();
  // Only synchronous property setup
  this.name = config.name;
  this.port = config.port;
  // ... other sync setup ...
  // NO async calls here!
}

// New method for async initialization
async initialize(): Promise<void> {
  this.detectCarrierType();
  await this.openPort();
  await this.configureDevice();
  this.online = true;
}
```

---

### 3. finalInit() Called Too Early
**Location:** `Reticulum.ts` line 875

**Problem:**
```typescript
Transport.getInstance().interfaces.push(iface);
iface.finalInit(); // ❌ Called before async init completes
```

Interface is added to Transport and `finalInit()` is called immediately after constructor, before any async initialization.

**Solution:**
Call `finalInit()` only after async initialization:
```typescript
const iface = this.__createInterface(interfaceType, validatedConfig);
await iface.initialize(); // Wait for async setup
this._addInterface(iface, ...); // Now safe to add
```

---

### 4. No Ready Signal Mechanism
**Location:** Throughout interface lifecycle

**Problem:**
- No way for interfaces to signal readiness
- Transport immediately uses interfaces that may not be ready
- No status tracking (INITIALIZING → ONLINE → OFFLINE)

**Solution:**
Add interface state machine:
```typescript
enum InterfaceState {
  CREATED = 0,      // Constructor completed
  INITIALIZING = 1, // Async initialization in progress
  ONLINE = 2,       // Ready to send/receive
  OFFLINE = 3,      // Temporarily offline
  FAILED = 4        // Initialization failed
}

class Interface {
  state: InterfaceState = InterfaceState.CREATED;
  
  async initialize(): Promise<void> {
    this.state = InterfaceState.INITIALIZING;
    try {
      await this.performInitialization();
      this.state = InterfaceState.ONLINE;
    } catch (e) {
      this.state = InterfaceState.FAILED;
      throw e;
    }
  }
}
```

---

## Proposed Refactoring

### Phase 1: Fix Case Sensitivity

**File:** `src/Reticulum.ts`

Add normalization function:
```typescript
/**
 * Normalizes interface type name to PascalCase for schema lookup.
 * Examples:
 * - "rnodeinterface" -> "RNodeInterface"
 * - "tcpclientinterface" -> "TCPClientInterface"
 * - "RNodeInterface" -> "RNodeInterface" (unchanged)
 */
private __normalizeInterfaceType(type: string): string {
  // Special cases for acronyms
  const specialCases: { [key: string]: string } = {
    'rnodeinterface': 'RNodeInterface',
    'rnodemultiinterface': 'RNodeMultiInterface',
    'tcpclientinterface': 'TCPClientInterface',
    'tcpserverinterface': 'TCPServerInterface',
    'udpinterface': 'UDPInterface',
    'i2pinterface': 'I2PInterface',
    'ax25kissinterface': 'AX25KISSInterface',
    'kissinterface': 'KISSInterface',
    // ... etc
  };
  
  const lower = type.toLowerCase();
  if (specialCases[lower]) {
    return specialCases[lower];
  }
  
  // Default PascalCase conversion
  return type.charAt(0).toUpperCase() + type.slice(1);
}
```

Use in `__bringUpInterfaces()`:
```typescript
const interfaceType = interfaceConfig.get("type");
const normalizedType = this.__normalizeInterfaceType(interfaceType);
const interfaceSpecificSchema = InterfaceSchemas.get(normalizedType);
```

---

### Phase 2: Add Async Initialize Pattern

**File:** `src/interfaces/Interface.ts`

Add base class method:
```typescript
export abstract class Interface {
  state: InterfaceState = InterfaceState.CREATED;
  
  /**
   * Async initialization to be implemented by subclasses.
   * Called after constructor to perform async setup.
   * @returns Promise that resolves when initialization completes
   */
  async initialize(): Promise<void> {
    this.state = InterfaceState.INITIALIZING;
    try {
      await this.performInitialization();
      this.state = InterfaceState.ONLINE;
      this.online = true;
    } catch (e) {
      this.state = InterfaceState.FAILED;
      this.online = false;
      throw e;
    }
  }
  
  /**
   * Override in subclasses to perform async initialization
   */
  protected async performInitialization(): Promise<void> {
    // Default: no-op for synchronous interfaces
  }
}
```

---

### Phase 3: Update RNodeInterface

**File:** `src/interfaces/RNodeInterface.ts`

Refactor constructor:
```typescript
constructor(config: ValidatedConfig) {
  super();
  
  // ONLY synchronous setup
  this.hwMtu = RNodeInterface.HW_MTU;
  this.bitrate = RNodeInterface.BITRATE_GUESS;
  this.name = config.name;
  this.port = config.port;
  this.portOriginal = config.port;
  this.frequency = config.frequency;
  this.bandwidth = config.bandwidth;
  this.txpower = config.txpower;
  this.sf = config.sf;
  this.cr = config.cr;
  
  // NO async calls here!
}

/**
 * Perform async initialization
 */
protected async performInitialization(): Promise<void> {
  this.detectCarrierType();
  await this.openPort();
  await this.initializeRadio();
  // Radio is now ready
}
```

---

### Phase 4: Update Reticulum Initialization

**File:** `src/Reticulum.ts`

Make `__bringUpInterfaces()` async:
```typescript
private async __bringUpInterfaces(): Promise<void> {
  if (this.isSharedInstance || this.isStandaloneInstance) {
    rnsLog("Bringing up system interfaces...", LogLevel.VERBOSE);
    const interfacesSection = Reticulum.config?.getSection("interfaces");
    
    if (interfacesSection) {
      const initPromises: Promise<void>[] = [];
      
      for (const [name, interfaceConfigValue] of interfacesSection) {
        try {
          // ... validation code ...
          
          const interfaceInstance = this.__createInterface(normalizedType, validatedConfig);
          
          if (interfaceInstance) {
            // Start async initialization (don't await yet)
            const initPromise = interfaceInstance.initialize()
              .then(() => {
                // After successful init, add to transport
                this._addInterface(interfaceInstance, ...);
                rnsLog(`Interface ${name} online`, LogLevel.VERBOSE);
              })
              .catch((e) => {
                rnsLog(
                  `Failed to initialize ${name}: ${e.message}`,
                  LogLevel.ERROR
                );
                if (Reticulum.panicOnInterfaceError) {
                  throw e;
                }
              });
            
            initPromises.push(initPromise);
          }
        } catch (error) {
          // Handle validation errors
        }
      }
      
      // Wait for all interfaces to initialize (parallel)
      await Promise.allSettled(initPromises);
      rnsLog("Interface initialization complete", LogLevel.VERBOSE);
    }
  }
}
```

Update constructor to await:
```typescript
constructor(options = {}) {
  // ... existing sync setup ...
  
  this.__ensureDirectories();
  this.__loadConfig();
  this.__applyConfig();
  this.__startLocalInterface();
  
  // Initialize interfaces asynchronously
  this.__bringUpInterfaces().catch((e) => {
    rnsLog(`Critical error during interface initialization: ${e.message}`, LogLevel.CRITICAL);
  });
  
  // ... signal handlers ...
}
```

---

### Phase 5: Update Interface Registration

**File:** `src/Reticulum.ts`

Move interface registration logic:
```typescript
private async _addInterface(
  iface: Interface,
  mode?: number,
  // ... other params ...
): Promise<void> {
  if (!this.isConnectedToSharedInstance) {
    if (iface !== undefined && iface instanceof Interface) {
      // ... existing configuration code ...
      
      // Only add to Transport if interface is online
      if (iface.state === InterfaceState.ONLINE) {
        Transport.getInstance().interfaces.push(iface);
        iface.finalInit(); // Now safe to call
      } else {
        throw new Error(`Cannot add interface ${iface.name} - not online`);
      }
    }
  }
}
```

---

## Migration Strategy

### Step 1: Non-Breaking Changes
1. Add `InterfaceState` enum
2. Add `state` property to Interface base class
3. Add `initialize()` and `performInitialization()` to base class (default no-op)
4. Add case-insensitive type lookup

### Step 2: Update Individual Interfaces
Update each interface one at a time:
1. Move async code from constructor to `performInitialization()`
2. Test thoroughly
3. Repeat for next interface

### Step 3: Update Reticulum
1. Make `__bringUpInterfaces()` async
2. Update constructor to handle async initialization
3. Update `_addInterface()` to check interface state

### Step 4: Testing
1. Test with all interface types
2. Test with various config file formats (case variations)
3. Test error handling (port not found, device errors, etc.)
4. Test parallel initialization
5. Test panic-on-error behavior

---

## Benefits

1. ✅ **Case-insensitive config** - Works with any casing
2. ✅ **Proper async handling** - No unhandled promise rejections
3. ✅ **Clear state tracking** - Know exactly when interfaces are ready
4. ✅ **Better error handling** - Errors properly propagated and logged
5. ✅ **Parallel initialization** - All interfaces start at once (faster startup)
6. ✅ **No race conditions** - Transport only uses ready interfaces

---

## Timeline

- **Step 1:** 1-2 hours (add base infrastructure)
- **Step 2:** 2-4 hours per interface type (8-10 interface types)
- **Step 3:** 2-3 hours (update Reticulum)
- **Step 4:** 4-6 hours (comprehensive testing)

**Total:** ~20-30 hours for complete refactoring

---

## Example: Before vs After

### Before (Current)
```typescript
// Constructor
constructor(config) {
  super();
  this.port = config.port;
  this.openPort(); // ❌ Async call in constructor
}

// Reticulum
const iface = new RNodeInterface(config); // Returns immediately
Transport.getInstance().interfaces.push(iface); // ❌ May not be ready
iface.finalInit(); // ❌ Called before async init
```

### After (Proposed)
```typescript
// Constructor
constructor(config) {
  super();
  this.port = config.port;
  // No async calls
}

// Async initialization
async performInitialization() {
  await this.openPort(); // ✅ Properly awaited
}

// Reticulum
const iface = new RNodeInterface(config);
await iface.initialize(); // ✅ Wait for ready
Transport.getInstance().interfaces.push(iface); // ✅ Now safe
iface.finalInit(); // ✅ Called after initialization
```
