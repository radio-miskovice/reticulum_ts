# ConfigSchema API Reference

**Module**: `ConfigSchema.ts`  
**Version**: TypeScript configuration validation system  
**Lines of Code**: 457  
**Last Updated**: January 2026

## Table of Contents

1. [Overview](#overview)
2. [Quick Start](#quick-start)
3. [Types](#types)
4. [Functions](#functions)
5. [Schemas](#schemas)
6. [Schema Registry](#schema-registry)
7. [Type Conversion](#type-conversion)
8. [Validation Rules](#validation-rules)
9. [Usage Examples](#usage-examples)
10. [Error Handling](#error-handling)
11. [Best Practices](#best-practices)

---

## Overview

The ConfigSchema module provides a robust configuration validation system for Reticulum. It:
- Validates configuration values against type schemas
- Converts string values to appropriate types (string, number, integer, boolean, array)
- Supports enum validation with case-insensitive matching
- Provides required/optional property checking
- Maps configuration keys to target property names
- Handles interface-specific configuration validation

**Key Features**:
- **Type Safety**: Automatic type conversion and validation
- **Enum Support**: Case-insensitive enum value matching
- **Schema Composition**: Merge common and specific schemas
- **Default Values**: Automatic default value application
- **Target Mapping**: Map config keys to different property names
- **Interface Registry**: Centralized interface schema lookup

---

## Quick Start

### Basic Configuration Validation

```typescript
import { validateConfig, ConfigSchema } from './ConfigSchema';
import { ConfigObj } from './vendor/config_object';

// Define schema
const mySchema: ConfigSchema = {
  host: {
    type: 'string',
    required: true,
    description: 'Server hostname'
  },
  port: {
    type: 'integer',
    default: 8080,
    description: 'Server port'
  },
  enabled: {
    type: 'boolean',
    default: true,
    description: 'Enable server'
  }
};

// Load configuration
const config = new ConfigObj(/* ... */);

// Validate and extract
const validated = validateConfig(config, mySchema, 'ServerConfig');
console.log(validated.host);    // string
console.log(validated.port);    // number
console.log(validated.enabled); // boolean
```

### Interface Section Validation

```typescript
import { ValidateSection } from './ConfigSchema';

// Configuration has a section like [Interface MyRadio]
const interfaceSection = config.getSections()['Interface MyRadio'];

// Automatically loads schema based on 'type' field
const interfaceConfig = ValidateSection(
  interfaceSection,
  {}, // Schema determined by type field
  'MyRadio'
);
```

---

## Types

### PropertyType

**Purpose**: Defines supported configuration value types.

**Definition**:
```typescript
type PropertyType = 
  | "string"
  | "number"
  | "integer"
  | "boolean"
  | "array";
```

**Type Details**:
| Type | Description | Example Input | Converted Output |
|------|-------------|---------------|------------------|
| `string` | Text value | `"localhost"` | `"localhost"` |
| `number` | Floating point | `"3.14"` | `3.14` |
| `integer` | Whole number | `"42"` | `42` |
| `boolean` | True/false | `"yes"`, `"1"`, `"true"` | `true` |
| `array` | Comma-separated list | `"a,b,c"` | `["a", "b", "c"]` |

---

### SchemaProperty

**Purpose**: Defines validation rules for a single configuration property.

**Definition**:
```typescript
interface SchemaProperty {
  type: PropertyType;
  required?: boolean;
  default?: any;
  description?: string;
  arrayItemType?: PropertyType;
  target?: string;
  enum?: string[];
}
```

**Properties**:
| Property | Type | Description |
|----------|------|-------------|
| `type` | `PropertyType` | Value type (required) |
| `required` | `boolean?` | Property must be present (default: false) |
| `default` | `any?` | Default value if missing |
| `description` | `string?` | Human-readable description |
| `arrayItemType` | `PropertyType?` | Type of array items (for array type) |
| `target` | `string?` | Map to different property name |
| `enum` | `string[]?` | Allowed values (case-insensitive) |

**Example**:
```typescript
const portProperty: SchemaProperty = {
  type: 'integer',
  required: false,
  default: 8080,
  description: 'TCP server port'
};

const modeProperty: SchemaProperty = {
  type: 'string',
  required: true,
  enum: ['client', 'server', 'peer'],
  description: 'Connection mode'
};
```

---

### ConfigSchema

**Purpose**: Complete schema definition for a configuration section.

**Definition**:
```typescript
interface ConfigSchema {
  [key: string]: SchemaProperty;
}
```

**Example**:
```typescript
const NetworkSchema: ConfigSchema = {
  host: {
    type: 'string',
    required: true,
    target: 'hostname'
  },
  port: {
    type: 'integer',
    default: 4242
  },
  timeout: {
    type: 'number',
    default: 30.0
  },
  retry: {
    type: 'boolean',
    default: true
  }
};
```

---

### ValidatedConfig

**Purpose**: Result of configuration validation.

**Definition**:
```typescript
interface ValidatedConfig {
  [key: string]: any;
}
```

**Properties**:
- Keys are property names (or `target` names if specified)
- Values are converted to appropriate types
- Missing optional properties with defaults are populated
- Only includes properties from schema (extra config values ignored)

---

## Functions

### validateConfig()

**Purpose**: Validate configuration against a schema.

**Signature**:
```typescript
function validateConfig(
  config: ConfigObj,
  schema: ConfigSchema,
  sectionName: string
): ValidatedConfig
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `config` | `ConfigObj` | Configuration object to validate |
| `schema` | `ConfigSchema` | Schema to validate against |
| `sectionName` | `string` | Section name for error messages |

**Returns**:
- `ValidatedConfig`: Object with validated and typed values

**Throws**:
- `Error`: If required properties missing or type conversion fails

**Behavior**:
1. Iterates through schema properties
2. Checks required properties exist
3. Applies default values for missing optional properties
4. Converts values to expected types
5. Collects all validation errors
6. Throws error with all validation failures

**Example**:
```typescript
const validated = validateConfig(
  config,
  ReticulumSchema,
  'Reticulum'
);
```

---

### ValidateSection()

**Purpose**: Validate a configuration section with interface support.

**Signature**:
```typescript
function ValidateSection(
  section: ConfigObj,
  schema: ConfigSchema,
  name?: string
): ValidatedConfig
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `section` | `ConfigObj` | Configuration section |
| `schema` | `ConfigSchema` | Schema (or empty for interface mode) |
| `name` | `string?` | Interface name (enables interface mode) |

**Returns**:
- `ValidatedConfig`: Validated configuration with target property names

**Throws**:
- `Error`: If validation fails or interface type unknown

**Modes**:

#### Regular Section Mode (no `name`)
```typescript
const logConfig = ValidateSection(
  logSection,
  LoggingSchema
);
```

#### Interface Section Mode (with `name`)
```typescript
// Reads 'type' field from config
// Loads CommonInterfaceSchema + type-specific schema
// Returns validated config with 'name' property
const ifaceConfig = ValidateSection(
  interfaceSection,
  {}, // Schema determined by type
  'MyInterface'
);
```

**Behavior (Interface Mode)**:
1. Reads `type` field from section
2. Looks up interface schema from registry
3. Merges `CommonInterfaceSchema` with type-specific schema
4. Validates using merged schema
5. Uses `target` properties for output keys
6. Adds `name` field to output if in schema

---

### convertType()

**Purpose**: Convert configuration string value to typed value.

**Signature**:
```typescript
function convertType(
  value: any,
  prop: SchemaProperty,
  key: string
): any
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `value` | `any` | Value to convert (typically string) |
| `prop` | `SchemaProperty` | Property schema with type info |
| `key` | `string` | Property key (for error messages) |

**Returns**:
- Converted value in appropriate type

**Throws**:
- `Error`: If conversion fails or value invalid

**Note**: Internal function, not exported.

---

### loadSchema()

**Purpose**: Load schema from JSON file.

**Signature**:
```typescript
function loadSchema(schemaName: string): ConfigSchema
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `schemaName` | `string` | Schema file name (without .json) |

**Returns**:
- `ConfigSchema`: Loaded schema object

**Throws**:
- `Error`: If file not found or JSON invalid

**File Location**:
```
src/schemas/
├── LoggingSchema.json
├── ReticulumSchema.json
├── CommonInterfaceSchema.json
├── AutoInterfaceSchema.json
├── KISSInterfaceSchema.json
└── ... (other interface schemas)
```

**Note**: Internal function, not exported.

---

### getInterfaceSchema()

**Purpose**: Get schema for specific interface type.

**Signature**:
```typescript
function getInterfaceSchema(
  interfaceType: string
): ConfigSchema | undefined
```

**Parameters**:
| Name | Type | Description |
|------|------|-------------|
| `interfaceType` | `string` | Interface type name |

**Returns**:
- `ConfigSchema | undefined`: Schema or undefined if not found

**Example**:
```typescript
const schema = getInterfaceSchema('TCPServerInterface');
if (schema) {
  console.log('Schema found:', Object.keys(schema));
}
```

---

## Schemas

### LoggingSchema

**Purpose**: Validates logging section configuration.

**Source**: `schemas/LoggingSchema.json`

**Common Properties**:
- `loglevel`: Logging verbosity level
- `destination`: Log output destination (file path or 'console')

**Example Config**:
```ini
[logging]
loglevel = 4
destination = /var/log/reticulum.log
```

---

### ReticulumSchema

**Purpose**: Validates core Reticulum configuration.

**Source**: `schemas/ReticulumSchema.json`

**Common Properties**:
- `enable_transport`: Enable transport node functionality
- `share_instance`: Share instance with local clients
- `shared_instance_port`: Port for shared instance
- `instance_control_port`: Port for instance control
- `panic_on_interface_error`: Panic on interface errors

**Example Config**:
```ini
[reticulum]
enable_transport = yes
share_instance = yes
shared_instance_port = 37428
panic_on_interface_error = no
```

---

### CommonInterfaceSchema

**Purpose**: Common properties shared by all interface types.

**Source**: `schemas/CommonInterfaceSchema.json`

**Common Properties**:
- `type`: Interface type (AutoInterface, TCPServerInterface, etc.)
- `enabled`: Enable/disable interface
- `outgoing`: Allow outgoing traffic
- `mode`: Interface mode (full, access, boundary, etc.)
- `ifac_size`: Interface access code size

**Merged With**: Type-specific schemas in `ValidateSection()`

**Example Config**:
```ini
[Interface MyRadio]
type = RNodeInterface
enabled = yes
outgoing = yes
mode = full
```

---

### Interface-Specific Schemas

#### AutoInterfaceSchema

**Purpose**: Auto-discovered local network interface.

**Source**: `schemas/AutoInterfaceSchema.json`

**Specific Properties**:
- `group_id`: Multicast group identifier
- `discovery_scope`: Network discovery scope
- `discovery_port`: UDP port for discovery
- `data_port`: UDP port for data
- `allowed_interfaces`: List of allowed network interfaces

---

#### KISSInterfaceSchema

**Purpose**: KISS TNC (Terminal Node Controller) interface.

**Source**: `schemas/KISSInterfaceSchema.json`

**Specific Properties**:
- `port`: Serial port path
- `speed`: Serial baud rate
- `databits`: Data bits (7 or 8)
- `parity`: Parity (none, even, odd)
- `stopbits`: Stop bits (1 or 2)
- `preamble`: Preamble bytes
- `txtail`: TX tail bytes
- `persistence`: CSMA persistence
- `slottime`: CSMA slot time

---

#### AX25KISSInterfaceSchema

**Purpose**: AX.25 KISS interface with call signs.

**Source**: `schemas/AX25KISSInterfaceSchema.json`

**Extends**: KISSInterfaceSchema

**Additional Properties**:
- `callsign`: Station call sign
- `ssid`: Station SSID

---

#### TCPServerInterfaceSchema

**Purpose**: TCP server listening for connections.

**Source**: `schemas/TCPServerInterfaceSchema.json`

**Specific Properties**:
- `listen_ip`: IP address to bind
- `listen_port`: Port to listen on

**Aliases**:
- `BackboneInterface`: Uses same schema

---

#### TCPClientInterfaceSchema

**Purpose**: TCP client connecting to server.

**Source**: `schemas/TCPClientInterfaceSchema.json`

**Specific Properties**:
- `target_host`: Server hostname
- `target_port`: Server port

**Aliases**:
- `BackboneClientInterface`: Uses same schema

---

#### RNodeInterfaceSchema

**Purpose**: RNode LoRa radio interface.

**Source**: `schemas/RNodeInterfaceSchema.json`

**Specific Properties**:
- `port`: Serial port path
- `frequency`: RF frequency in Hz
- `bandwidth`: LoRa bandwidth in Hz
- `txpower`: Transmit power in dBm
- `spreadingfactor`: LoRa spreading factor
- `codingrate`: LoRa coding rate
- `id_callsign`: Station call sign
- `id_interval`: Identification interval

---

#### RNodeMultiInterfaceSchema

**Purpose**: Multiple RNode sub-interfaces.

**Source**: `schemas/RNodeMultiInterfaceSchema.json`

**Specific Properties**:
- `port`: Serial port path
- `subinterfaces`: Array of sub-interface configs

**Note**: Sub-interface array parsing done manually in constructor.

---

#### SerialInterfaceSchema

**Purpose**: Generic serial interface.

**Source**: `schemas/SerialInterfaceSchema.json`

**Specific Properties**:
- `port`: Serial port path
- `speed`: Baud rate

---

#### UDPInterfaceSchema

**Purpose**: UDP network interface.

**Source**: `schemas/UDPInterfaceSchema.json`

**Specific Properties**:
- `listen_ip`: IP to bind
- `listen_port`: Port to listen
- `forward_ip`: Forward destination IP
- `forward_port`: Forward destination port

---

#### I2PInterfaceSchema

**Purpose**: I2P (Invisible Internet Project) interface.

**Source**: `schemas/I2PInterfaceSchema.json`

**Specific Properties**:
- `peers`: List of I2P peer addresses
- `connectable`: Accept incoming connections

---

#### PipeInterfaceSchema

**Purpose**: Named pipe interface.

**Source**: `schemas/PipeInterfaceSchema.json`

**Specific Properties**:
- `pipe_path`: Path to named pipe

---

#### LocalClientInterfaceSchema

**Purpose**: Local UNIX socket client.

**Source**: `schemas/LocalClientInterfaceSchema.json`

**Specific Properties**:
- `target_socket_path`: Path to server socket

---

#### LocalServerInterfaceSchema

**Purpose**: Local UNIX socket server.

**Source**: `schemas/LocalServerInterfaceSchema.json`

**Specific Properties**:
- `socket_path`: Path for server socket

---

## Schema Registry

### InterfaceSchemas Map

**Purpose**: Central registry mapping interface types to schemas.

**Definition**:
```typescript
const InterfaceSchemas = new Map<string, ConfigSchema>([
  ["AutoInterface", AutoInterfaceSchema],
  ["AX25KISSInterface", AX25KISSInterfaceSchema],
  ["KISSInterface", KISSInterfaceSchema],
  ["LocalClientInterface", LocalClientInterfaceSchema],
  ["LocalServerInterface", LocalServerInterfaceSchema],
  ["TCPClientInterface", TCPClientInterfaceSchema],
  ["TCPServerInterface", TCPServerInterfaceSchema],
  ["BackboneInterface", TCPServerInterfaceSchema],
  ["BackboneClientInterface", TCPClientInterfaceSchema],
  ["SerialInterface", SerialInterfaceSchema],
  ["RNodeInterface", RNodeInterfaceSchema],
  ["RNodeMultiInterface", RNodeMultiInterfaceSchema],
  ["PipeInterface", PipeInterfaceSchema],
  ["UDPInterface", UDPInterfaceSchema],
  ["I2PInterface", I2PInterfaceSchema],
]);
```

**Supported Types** (15 total):
| Interface Type | Schema | Aliases |
|----------------|--------|---------|
| AutoInterface | AutoInterfaceSchema | - |
| AX25KISSInterface | AX25KISSInterfaceSchema | - |
| KISSInterface | KISSInterfaceSchema | - |
| LocalClientInterface | LocalClientInterfaceSchema | - |
| LocalServerInterface | LocalServerInterfaceSchema | - |
| TCPClientInterface | TCPClientInterfaceSchema | BackboneClientInterface |
| TCPServerInterface | TCPServerInterfaceSchema | BackboneInterface |
| SerialInterface | SerialInterfaceSchema | - |
| RNodeInterface | RNodeInterfaceSchema | - |
| RNodeMultiInterface | RNodeMultiInterfaceSchema | - |
| PipeInterface | PipeInterfaceSchema | - |
| UDPInterface | UDPInterfaceSchema | - |
| I2PInterface | I2PInterfaceSchema | - |

---

## Type Conversion

### String Type

**Input**: Any string value  
**Output**: String (potentially validated against enum)

**Enum Validation**:
- Case-insensitive matching
- Returns canonical enum value

**Example**:
```typescript
// Schema with enum
{
  mode: {
    type: 'string',
    enum: ['Full', 'Access', 'Roaming', 'Boundary']
  }
}

// Config value: "full" or "FULL" or "Full"
// Result: "Full" (canonical value)
```

---

### Integer Type

**Input**: String representation of integer  
**Output**: Number (integer)  
**Conversion**: `parseInt(value, 10)`

**Valid Inputs**:
- `"42"` → `42`
- `"0"` → `0`
- `"-10"` → `-10`

**Invalid Inputs**:
- `"3.14"` → `3` (truncates)
- `"abc"` → Error
- `""` → Error

---

### Number Type

**Input**: String representation of number  
**Output**: Number (float)  
**Conversion**: `parseFloat(value)`

**Valid Inputs**:
- `"3.14"` → `3.14`
- `"42"` → `42`
- `"-2.5"` → `-2.5`

**Invalid Inputs**:
- `"abc"` → Error
- `""` → Error

---

### Boolean Type

**Input**: String representation of boolean  
**Output**: Boolean  
**Case-Insensitive**

**True Values**: `"true"`, `"1"`, `"yes"`, `"on"`  
**False Values**: `"false"`, `"0"`, `"no"`, `"off"`

**Examples**:
- `"YES"` → `true`
- `"True"` → `true`
- `"1"` → `true`
- `"no"` → `false`
- `"OFF"` → `false`
- `"maybe"` → Error

---

### Array Type

**Input**: Comma-separated string  
**Output**: Array of values

**Processing**:
1. Split by comma
2. Trim whitespace from each item
3. Filter out empty strings
4. Convert items if `arrayItemType` specified

**Examples**:
```typescript
// String array
"a, b, c" → ["a", "b", "c"]

// Integer array (with arrayItemType: 'integer')
"1, 2, 3" → [1, 2, 3]

// Empty handling
"a,  , b" → ["a", "b"]
```

**With arrayItemType**:
```typescript
{
  ports: {
    type: 'array',
    arrayItemType: 'integer'
  }
}

// Config: ports = 8080, 8081, 8082
// Result: [8080, 8081, 8082]
```

---

## Validation Rules

### Required Properties

**Rule**: Property must be present in configuration.

**Schema**:
```typescript
{
  hostname: {
    type: 'string',
    required: true
  }
}
```

**Behavior**:
- Missing required property → Error collected
- Present with value → Validated and converted
- Present with undefined → Error

---

### Optional Properties

**Rule**: Property may be absent.

**Schema**:
```typescript
{
  timeout: {
    type: 'number',
    required: false  // or omitted (default)
  }
}
```

**Behavior**:
- Missing without default → Omitted from result
- Missing with default → Default value used
- Present → Validated and converted

---

### Default Values

**Rule**: Value used when property missing.

**Schema**:
```typescript
{
  port: {
    type: 'integer',
    default: 8080
  }
}
```

**Behavior**:
- Property missing → Default applied
- Property present → Config value used (default ignored)
- Property explicitly `undefined` → Default NOT applied

---

### None Handling

**Rule**: Python-style "None" values are treated as missing.

**Special Values**:
- `"None"` → Treated as missing
- `"none"` → Treated as missing
- `undefined` → Treated as missing

**Behavior**:
```typescript
// Config: enabled = None
// Schema: { enabled: { type: 'boolean', default: true } }
// Result: enabled property NOT included (default not applied for explicit None)
```

---

### Target Property Mapping

**Rule**: Map config key to different output property name.

**Schema**:
```typescript
{
  listen_port: {
    type: 'integer',
    target: 'port'  // Output uses 'port' instead of 'listen_port'
  }
}
```

**Behavior**:
```typescript
// Config: listen_port = 4242
// Output: { port: 4242 }
```

**Use Cases**:
- Match Python property names
- Avoid naming conflicts
- Maintain backwards compatibility

---

### Enum Validation

**Rule**: Value must match one of allowed values.

**Schema**:
```typescript
{
  mode: {
    type: 'string',
    enum: ['Full', 'Access', 'Boundary']
  }
}
```

**Behavior**:
- Case-insensitive match: `"full"` matches `"Full"`
- Returns canonical value: `"full"` → `"Full"`
- No match → Error with list of valid values

---

### Nested Object Rejection

**Rule**: ConfigObj sections cannot be used as values.

**Error Scenario**:
```ini
[reticulum]
nested_section = [some_section]
```

**Behavior**:
```typescript
// If value is ConfigObj instance
→ Error: "Expected string but got nested configuration object"
```

---

## Usage Examples

### Example 1: Basic Reticulum Config

```typescript
import { validateConfig, ReticulumSchema } from './ConfigSchema';
import { ConfigObj } from './vendor/config_object';

// Load config file
const configPath = '/path/to/config.ini';
const configObj = new ConfigObj(configPath);

// Get Reticulum section
const reticulumSection = configObj.getSections()['reticulum'];

// Validate
try {
  const reticulumConfig = validateConfig(
    reticulumSection,
    ReticulumSchema,
    'Reticulum'
  );
  
  console.log('Transport enabled:', reticulumConfig.enable_transport);
  console.log('Instance port:', reticulumConfig.shared_instance_port);
} catch (error) {
  console.error('Configuration error:', error.message);
}
```

---

### Example 2: Interface Configuration

```typescript
import { ValidateSection } from './ConfigSchema';

// Config file has:
// [Interface MyRadio]
// type = RNodeInterface
// enabled = yes
// port = /dev/ttyUSB0
// frequency = 868000000
// bandwidth = 125000
// txpower = 7

const sections = configObj.getSections();

for (const [sectionName, sectionObj] of Object.entries(sections)) {
  if (sectionName.startsWith('Interface ')) {
    const interfaceName = sectionName.substring('Interface '.length);
    
    try {
      const interfaceConfig = ValidateSection(
        sectionObj,
        {}, // Schema auto-detected from 'type' field
        interfaceName
      );
      
      console.log(`Interface: ${interfaceConfig.name}`);
      console.log(`Type: ${interfaceConfig.type}`);
      console.log(`Enabled: ${interfaceConfig.enabled}`);
      console.log(`Port: ${interfaceConfig.port}`);
      
    } catch (error) {
      console.error(`Failed to load ${sectionName}:`, error.message);
    }
  }
}
```

---

### Example 3: Custom Schema

```typescript
import { validateConfig, ConfigSchema, SchemaProperty } from './ConfigSchema';

// Define custom schema
const DatabaseSchema: ConfigSchema = {
  host: {
    type: 'string',
    required: true,
    description: 'Database server hostname'
  },
  port: {
    type: 'integer',
    default: 5432,
    description: 'Database server port'
  },
  username: {
    type: 'string',
    required: true,
    description: 'Database username'
  },
  password: {
    type: 'string',
    required: true,
    description: 'Database password'
  },
  ssl: {
    type: 'boolean',
    default: true,
    description: 'Enable SSL connection'
  },
  pool_size: {
    type: 'integer',
    default: 10,
    description: 'Connection pool size'
  },
  timeout: {
    type: 'number',
    default: 30.0,
    description: 'Connection timeout in seconds'
  }
};

// Use schema
const dbConfig = validateConfig(
  configObj.getSections()['database'],
  DatabaseSchema,
  'Database'
);
```

---

### Example 4: Array Configuration

```typescript
import { ConfigSchema } from './ConfigSchema';

const ServerSchema: ConfigSchema = {
  allowed_ips: {
    type: 'array',
    arrayItemType: 'string',
    default: [],
    description: 'Allowed IP addresses'
  },
  ports: {
    type: 'array',
    arrayItemType: 'integer',
    description: 'Listening ports'
  }
};

// Config file:
// [server]
// allowed_ips = 192.168.1.0/24, 10.0.0.0/8
// ports = 8080, 8081, 8082

const serverConfig = validateConfig(
  configObj.getSections()['server'],
  ServerSchema,
  'Server'
);

// Result:
// serverConfig.allowed_ips = ["192.168.1.0/24", "10.0.0.0/8"]
// serverConfig.ports = [8080, 8081, 8082]
```

---

### Example 5: Enum Validation

```typescript
const NetworkSchema: ConfigSchema = {
  mode: {
    type: 'string',
    required: true,
    enum: ['Client', 'Server', 'Peer'],
    description: 'Network mode'
  },
  protocol: {
    type: 'string',
    default: 'TCP',
    enum: ['TCP', 'UDP', 'SCTP'],
    description: 'Transport protocol'
  }
};

// Config file:
// [network]
// mode = client      # Case insensitive
// protocol = tcp     # Returns canonical "TCP"

const netConfig = validateConfig(
  configObj.getSections()['network'],
  NetworkSchema,
  'Network'
);

// Result:
// netConfig.mode = "Client" (canonical)
// netConfig.protocol = "TCP" (canonical)
```

---

### Example 6: Target Property Mapping

```typescript
const LegacySchema: ConfigSchema = {
  listen_address: {
    type: 'string',
    target: 'bindAddress',  // Maps to different property name
    default: '0.0.0.0'
  },
  listen_port: {
    type: 'integer',
    target: 'bindPort',
    default: 8080
  }
};

// Config file:
// [server]
// listen_address = 192.168.1.100
// listen_port = 9000

const config = validateConfig(
  configObj.getSections()['server'],
  LegacySchema,
  'Server'
);

// Result uses target names:
// config.bindAddress = "192.168.1.100"
// config.bindPort = 9000
```

---

### Example 7: Error Handling

```typescript
import { validateConfig, ConfigSchema } from './ConfigSchema';

const StrictSchema: ConfigSchema = {
  required_field: {
    type: 'string',
    required: true
  },
  numeric_field: {
    type: 'integer',
    required: true
  }
};

try {
  const config = validateConfig(
    configSection,
    StrictSchema,
    'MySection'
  );
  console.log('Valid config:', config);
} catch (error) {
  // Error message format:
  // "MySection configuration validation failed:
  //   Missing required property 'required_field'
  //   Invalid value for 'numeric_field': Cannot convert 'abc' to integer"
  
  console.error('Validation failed:');
  console.error(error.message);
  
  // Parse error for specific handling
  if (error.message.includes('Missing required property')) {
    console.error('Required fields are missing');
  }
  if (error.message.includes('Cannot convert')) {
    console.error('Type conversion failed');
  }
}
```

---

## Error Handling

### Error Types

All validation errors throw standard JavaScript `Error` objects with descriptive messages.

**Error Message Format**:
```
{SectionName} configuration validation failed:
  {Error 1}
  {Error 2}
  ...
```

---

### Common Error Scenarios

#### Missing Required Property

**Cause**: Required property not in configuration

**Error Message**:
```
Section validation failed:
  Missing required property 'hostname'
```

**Prevention**:
```typescript
// Ensure all required fields in config file
[section]
hostname = localhost  # Required field
```

---

#### Type Conversion Failure

**Cause**: Value cannot be converted to expected type

**Error Messages**:
```
Invalid value for 'port': Cannot convert 'abc' to integer
Invalid value for 'enabled': Cannot convert 'maybe' to boolean
```

**Prevention**:
```typescript
// Use valid values for each type
port = 8080          # Valid integer
enabled = yes        # Valid boolean
timeout = 30.0       # Valid number
```

---

#### Invalid Enum Value

**Cause**: Value not in allowed enum list

**Error Message**:
```
Invalid value for 'mode': Invalid value 'invalid' for 'mode'. Must be one of: Full, Access, Boundary
```

**Prevention**:
```typescript
// Use one of the allowed values (case-insensitive)
mode = Full     # Valid
mode = access   # Valid (case-insensitive)
mode = invalid  # Invalid
```

---

#### Unknown Interface Type

**Cause**: Interface type not in registry

**Error Message**:
```
Interface 'MyRadio': Unknown interface type 'UnknownType'
```

**Prevention**:
```typescript
// Use supported interface types
type = RNodeInterface      # Valid
type = TCPServerInterface  # Valid
type = InvalidType         # Invalid
```

---

#### Missing Interface Type

**Cause**: Interface section lacks 'type' field

**Error Message**:
```
Interface 'MyRadio': Missing required 'type' field
```

**Prevention**:
```ini
[Interface MyRadio]
type = RNodeInterface  # Always specify type
enabled = yes
```

---

#### Nested Configuration Object

**Cause**: Trying to use ConfigObj section as value

**Error Message**:
```
Invalid value for 'setting': Expected string but got nested configuration object
```

**Prevention**:
```ini
# Wrong:
[section]
setting = [another_section]

# Right:
[section]
setting = some_value
```

---

### Validation Best Practices

#### 1. Check Required Fields First

```typescript
// Define required fields explicitly
const schema: ConfigSchema = {
  critical_setting: {
    type: 'string',
    required: true,
    description: 'This must be set'
  }
};
```

#### 2. Provide Sensible Defaults

```typescript
// Defaults for optional settings
const schema: ConfigSchema = {
  port: {
    type: 'integer',
    default: 8080,
    description: 'Server port'
  },
  timeout: {
    type: 'number',
    default: 30.0,
    description: 'Timeout in seconds'
  }
};
```

#### 3. Use Enums for Fixed Values

```typescript
// Restrict to known valid values
const schema: ConfigSchema = {
  log_level: {
    type: 'string',
    enum: ['DEBUG', 'INFO', 'WARNING', 'ERROR', 'CRITICAL'],
    default: 'INFO'
  }
};
```

#### 4. Add Descriptions

```typescript
// Help users understand settings
const schema: ConfigSchema = {
  max_connections: {
    type: 'integer',
    default: 100,
    description: 'Maximum concurrent client connections'
  }
};
```

#### 5. Validate Early

```typescript
// Validate during initialization
class MyComponent {
  constructor(configObj: ConfigObj) {
    try {
      this.config = validateConfig(
        configObj,
        MySchema,
        'MyComponent'
      );
    } catch (error) {
      console.error('Configuration error:', error.message);
      throw error; // Fail fast
    }
  }
}
```

---

## Best Practices

### Schema Design

**✓ DO**:
- Use descriptive property names
- Provide defaults for optional settings
- Use enums to restrict values
- Add descriptions for documentation
- Group related settings in sections

**✗ DON'T**:
- Make everything required
- Use cryptic property names
- Allow arbitrary string values when enum possible
- Omit default values for optional settings

---

### Type Selection

**String**:
- File paths
- Hostnames
- Identifiers
- Enum values

**Integer**:
- Port numbers
- Counts
- IDs
- Size limits

**Number**:
- Timeouts (seconds)
- Rates (packets/sec)
- Ratios
- Measurements

**Boolean**:
- Flags (enabled/disabled)
- Options (on/off)
- Permissions (allow/deny)

**Array**:
- Lists of addresses
- Multiple ports
- Tag lists
- Comma-separated values

---

### Validation Strategy

**Progressive Validation**:
1. Load configuration file
2. Validate core section first (Reticulum)
3. Validate logging section
4. Validate each interface section
5. Continue initialization only if all valid

**Error Collection**:
```typescript
const errors: string[] = [];

// Validate all sections
for (const [name, section] of Object.entries(sections)) {
  try {
    validateConfig(section, schemas[name], name);
  } catch (error) {
    errors.push(`${name}: ${error.message}`);
  }
}

// Report all errors at once
if (errors.length > 0) {
  console.error('Configuration has errors:');
  errors.forEach(e => console.error(`  ${e}`));
  process.exit(1);
}
```

---

### Interface Configuration

**Always**:
1. Specify `type` field
2. Set `enabled` explicitly
3. Provide required interface-specific settings
4. Use common interface properties (mode, outgoing, etc.)

**Example Template**:
```ini
[Interface MyInterface]
type = <InterfaceType>
enabled = yes
outgoing = yes
mode = full

# Interface-specific settings
# ...
```

---

### Testing Schemas

**Unit Test Approach**:
```typescript
describe('MySchema', () => {
  it('should accept valid configuration', () => {
    const config = new ConfigObj();
    config.set('required_field', 'value');
    config.set('optional_field', '123');
    
    const result = validateConfig(config, MySchema, 'Test');
    expect(result.required_field).toBe('value');
    expect(result.optional_field).toBe(123);
  });
  
  it('should reject missing required field', () => {
    const config = new ConfigObj();
    
    expect(() => {
      validateConfig(config, MySchema, 'Test');
    }).toThrow('Missing required property');
  });
});
```

---

## Related Documentation

- [Reticulum.py.md](./Reticulum.py.md) - Core Reticulum implementation
- [config.md](./config.md) - Configuration file format
- [config_examples/](./config_examples/) - Example configuration files
- [INTERFACE_IMPLEMENTATION.md](./INTERFACE_IMPLEMENTATION.md) - Interface implementation guide

---

**Document Version**: 1.0  
**Last Updated**: January 23, 2026  
**Maintainer**: Reticulum TypeScript Project
