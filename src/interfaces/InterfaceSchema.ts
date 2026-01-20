// Reticulum License
//
// Copyright (c) 2016-2025 Mark Qvist
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// - The Software shall not be used in any kind of system which includes amongst
//   its functions the ability to purposefully do harm to human beings.
//
// - The Software shall not be used, directly or indirectly, in the creation of
//   an artificial intelligence, machine learning or language model training
//   dataset, including but not limited to any use that contributes to the
//   training or development of such a model or algorithm.
//
// - The above copyright notice and this permission notice shall be included in
//   all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.

// JSON Schema definitions for interface configurations

import { ConfigObj } from '../vendor/config_object';
import { rnsLog, LogLevel } from '../RNS';

/**
 * Property type definitions for schema validation
 */
type PropertyType = 'string' | 'number' | 'integer' | 'boolean' | 'array';

/**
 * Schema property definition
 */
interface SchemaProperty {
  type: PropertyType;
  required?: boolean;
  default?: any;
  description?: string;
  arrayItemType?: PropertyType;
}

/**
 * Interface configuration schema
 */
interface InterfaceSchema {
  [key: string]: SchemaProperty;
}

/**
 * Validated configuration result
 */
export interface ValidatedConfig {
  [key: string]: any;
}

/**
 * Validate and extract configuration from ConfigObj according to schema
 * @param {ConfigObj} config - The configuration object to validate
 * @param {InterfaceSchema} schema - The schema to validate against
 * @param {string} interfaceName - Name of the interface type for error messages
 * @returns {ValidatedConfig} Validated configuration object
 * @throws {Error} If required properties are missing or types are invalid
 */
export function validateConfig(
  config: ConfigObj,
  schema: InterfaceSchema,
  interfaceName: string
): ValidatedConfig {
  const result: ValidatedConfig = {};
  const errors: string[] = [];

  // Validate each property in the schema
  for (const [key, prop] of Object.entries(schema)) {
    const value = config.get(key);

    // Check required properties
    if (prop.required && value === undefined) {
      errors.push(`Missing required property '${key}'`);
      continue;
    }

    // Use default if value is missing
    if (value === undefined) {
      if (prop.default !== undefined) {
        result[key] = prop.default;
      }
      continue;
    }

    // Validate and convert type
    try {
      result[key] = convertType(value, prop, key);
    } catch (e) {
      errors.push(`Invalid value for '${key}': ${(e as Error).message}`);
    }
  }

  // Report validation errors
  if (errors.length > 0) {
    const errorMsg = `${interfaceName} configuration validation failed:\n  ${errors.join('\n  ')}`;
    rnsLog(errorMsg, LogLevel.ERROR);
    throw new Error(errorMsg);
  }

  return result;
}

/**
 * Convert a value from ConfigObj to the expected type
 * @param {any} value - The value to convert
 * @param {SchemaProperty} prop - The property schema
 * @param {string} key - The property key for error messages
 * @returns {any} Converted value
 * @throws {Error} If conversion fails
 */
function convertType(value: any, prop: SchemaProperty, key: string): any {
  if (value instanceof ConfigObj) {
    throw new Error(`Expected ${prop.type} but got nested configuration object`);
  }

  const strValue = String(value);

  switch (prop.type) {
    case 'string':
      return strValue;

    case 'integer':
      const intVal = parseInt(strValue, 10);
      if (isNaN(intVal)) {
        throw new Error(`Cannot convert '${strValue}' to integer`);
      }
      return intVal;

    case 'number':
      const numVal = parseFloat(strValue);
      if (isNaN(numVal)) {
        throw new Error(`Cannot convert '${strValue}' to number`);
      }
      return numVal;

    case 'boolean':
      const lowerVal = strValue.toLowerCase().trim();
      if (lowerVal === 'true' || lowerVal === '1' || lowerVal === 'yes' || lowerVal === 'on') {
        return true;
      } else if (lowerVal === 'false' || lowerVal === '0' || lowerVal === 'no' || lowerVal === 'off') {
        return false;
      }
      throw new Error(`Cannot convert '${strValue}' to boolean`);

    case 'array':
      // Parse comma-separated values
      const items = strValue.split(',').map(s => s.trim()).filter(s => s.length > 0);
      if (prop.arrayItemType) {
        return items.map((item, idx) => {
          try {
            return convertType(item, { type: prop.arrayItemType! }, `${key}[${idx}]`);
          } catch (e) {
            throw new Error(`Array item ${idx}: ${(e as Error).message}`);
          }
        });
      }
      return items;

    default:
      throw new Error(`Unknown type '${prop.type}'`);
  }
}

/**
 * Get all property keys defined in a schema
 * @param {InterfaceSchema} schema - The schema
 * @returns {string[]} Array of property keys
 */
export function getSchemaKeys(schema: InterfaceSchema): string[] {
  return Object.keys(schema);
}

/**
 * Get required property keys from a schema
 * @param {InterfaceSchema} schema - The schema
 * @returns {string[]} Array of required property keys
 */
export function getRequiredKeys(schema: InterfaceSchema): string[] {
  return Object.entries(schema)
    .filter(([, prop]) => prop.required)
    .map(([key]) => key);
}

/**
 * Get optional property keys from a schema
 * @param {InterfaceSchema} schema - The schema
 * @returns {string[]} Array of optional property keys
 */
export function getOptionalKeys(schema: InterfaceSchema): string[] {
  return Object.entries(schema)
    .filter(([, prop]) => !prop.required)
    .map(([key]) => key);
}

/**
 * AutoInterface configuration schema
 */
export const AutoInterfaceSchema: InterfaceSchema = {
  name: {
    type: 'string',
    required: true,
    description: 'Interface name'
  },
  group_id: {
    type: 'string',
    required: false,
    default: 'reticulum',
    description: 'Multicast group ID for peer discovery'
  },
  discovery_scope: {
    type: 'string',
    required: false,
    default: 'link',
    description: 'IPv6 multicast scope (link, admin, site, organisation, global)'
  },
  discovery_port: {
    type: 'integer',
    required: false,
    description: 'UDP port for multicast peer discovery'
  },
  multicast_address_type: {
    type: 'string',
    required: false,
    default: 'temporary',
    description: 'Multicast address type (permanent, temporary)'
  },
  data_port: {
    type: 'integer',
    required: false,
    description: 'UDP port for data transmission'
  },
  devices: {
    type: 'array',
    required: false,
    arrayItemType: 'string',
    description: 'List of allowed network interfaces'
  },
  ignored_devices: {
    type: 'array',
    required: false,
    arrayItemType: 'string',
    description: 'List of network interfaces to ignore'
  },
  configured_bitrate: {
    type: 'integer',
    required: false,
    description: 'Configured interface bitrate in bits per second'
  }
};

/**
 * AX25KISSInterface configuration schema
 */
export const AX25KISSInterfaceSchema: InterfaceSchema = {
  name: {
    type: 'string',
    required: true,
    description: 'Interface name'
  },
  preamble: {
    type: 'integer',
    required: false,
    default: 350,
    description: 'Transmit preamble (key-up) time in milliseconds'
  },
  txtail: {
    type: 'integer',
    required: false,
    default: 20,
    description: 'Transmit tail time in milliseconds'
  },
  persistence: {
    type: 'integer',
    required: false,
    default: 64,
    description: 'Carrier sense persistence parameter (0-255)'
  },
  slottime: {
    type: 'integer',
    required: false,
    default: 20,
    description: 'Slot time (inter-frame delay) in milliseconds'
  },
  flow_control: {
    type: 'boolean',
    required: false,
    default: false,
    description: 'Enable flow control for TNC communication'
  },
  host: {
    type: 'string',
    required: false,
    default: 'localhost',
    description: 'TCP hostname or IP address for KISS TNC connection'
  },
  port: {
    type: 'integer',
    required: false,
    default: 8001,
    description: 'TCP port for KISS TNC connection'
  },
  callsign: {
    type: 'string',
    required: false,
    default: '',
    description: 'Amateur radio callsign for AX.25 source address (3-6 characters)'
  },
  ssid: {
    type: 'integer',
    required: false,
    default: -1,
    description: 'AX.25 SSID (Secondary Station Identifier, 0-15)'
  }
};

/**
 * KISSInterface configuration schema
 */
export const KISSInterfaceSchema: InterfaceSchema = {
  name: {
    type: 'string',
    required: false,
    default: 'KISS',
    description: 'Interface name'
  },
  port: {
    type: 'string',
    required: true,
    description: 'Serial port device path (e.g., /dev/ttyUSB0, COM3)'
  },
  speed: {
    type: 'integer',
    required: false,
    default: 9600,
    description: 'Serial port baud rate in bits per second'
  },
  databits: {
    type: 'integer',
    required: false,
    default: 8,
    description: 'Number of data bits (5, 6, 7, or 8)'
  },
  parity: {
    type: 'string',
    required: false,
    default: 'N',
    description: 'Parity checking (N=none, E=even, O=odd)'
  },
  stopbits: {
    type: 'integer',
    required: false,
    default: 1,
    description: 'Number of stop bits (1 or 2)'
  },
  preamble: {
    type: 'integer',
    required: false,
    default: 350,
    description: 'Transmit preamble (key-up) time in milliseconds'
  },
  txtail: {
    type: 'integer',
    required: false,
    default: 20,
    description: 'Transmit tail time in milliseconds'
  },
  persistence: {
    type: 'integer',
    required: false,
    default: 64,
    description: 'Carrier sense persistence parameter (0-255)'
  },
  slottime: {
    type: 'integer',
    required: false,
    default: 20,
    description: 'Slot time (inter-frame delay) in milliseconds'
  },
  flow_control: {
    type: 'boolean',
    required: false,
    default: false,
    description: 'Enable flow control for TNC communication'
  },
  id_interval: {
    type: 'integer',
    required: false,
    description: 'Beacon interval in seconds for station identification'
  },
  id_callsign: {
    type: 'string',
    required: false,
    default: '',
    description: 'Callsign or identification data for periodic beacon'
  }
};

/**
 * LocalClientInterface configuration schema
 */
export const LocalClientInterfaceSchema: InterfaceSchema = {
  name: {
    type: 'string',
    required: true,
    description: 'Interface name'
  },
  target_port: {
    type: 'integer',
    required: false,
    description: 'TCP port to connect to (for local connections)'
  },
  socket_path: {
    type: 'string',
    required: false,
    description: 'Unix socket path (if AF_UNIX is supported)'
  }
};

/**
 * LocalServerInterface configuration schema
 */
export const LocalServerInterfaceSchema: InterfaceSchema = {
  name: {
    type: 'string',
    required: false,
    default: 'Reticulum',
    description: 'Interface name'
  },
  bind_port: {
    type: 'integer',
    required: false,
    description: 'TCP port to bind to for accepting client connections'
  },
  socket_path: {
    type: 'string',
    required: false,
    description: 'Unix socket path to bind to (if AF_UNIX is supported)'
  }
};

/**
 * TCPClientInterface configuration schema
 */
export const TCPClientInterfaceSchema: InterfaceSchema = {
  name: {
    type: 'string',
    required: false,
    default: 'TCP',
    description: 'Interface name'
  },
  host: {
    type: 'string',
    required: false,
    default: 'localhost',
    description: 'Target host to connect to'
  },
  port: {
    type: 'integer',
    required: false,
    default: 5000,
    description: 'Target port to connect to'
  }
};

/**
 * TCPServerInterface configuration schema
 */
export const TCPServerInterfaceSchema: InterfaceSchema = {
  name: {
    type: 'string',
    required: false,
    default: 'TCPServer',
    description: 'Interface name'
  },
  address: {
    type: 'string',
    required: false,
    default: '0.0.0.0',
    description: 'Bind address'
  },
  port: {
    type: 'integer',
    required: false,
    default: 5000,
    description: 'Bind port'
  }
};

/**
 * SerialInterface configuration schema
 */
export const SerialInterfaceSchema: InterfaceSchema = {
  name: {
    type: 'string',
    required: false,
    default: 'Serial',
    description: 'Interface name'
  },
  port: {
    type: 'string',
    required: true,
    description: 'Serial port device path (e.g., /dev/ttyUSB0, COM1)'
  },
  speed: {
    type: 'integer',
    required: false,
    default: 9600,
    description: 'Baud rate'
  },
  databits: {
    type: 'integer',
    required: false,
    default: 8,
    description: 'Number of data bits'
  },
  parity: {
    type: 'string',
    required: false,
    default: 'N',
    description: 'Parity (N=none, E=even, O=odd)'
  },
  stopbits: {
    type: 'integer',
    required: false,
    default: 1,
    description: 'Number of stop bits'
  }
};

/**
 * RNodeInterface configuration schema
 */
export const RNodeInterfaceSchema: InterfaceSchema = {
  name: {
    type: 'string',
    required: false,
    default: 'RNode',
    description: 'Interface name'
  },
  port: {
    type: 'string',
    required: false,
    default: '/dev/ttyUSB0',
    description: 'Serial port device path'
  },
  frequency: {
    type: 'integer',
    required: false,
    default: 867000000,
    description: 'Operating frequency in Hz (137 MHz - 3 GHz)'
  },
  bandwidth: {
    type: 'integer',
    required: false,
    default: 125000,
    description: 'Bandwidth in Hz'
  },
  txpower: {
    type: 'integer',
    required: false,
    default: 14,
    description: 'TX power in dBm'
  },
  sf: {
    type: 'integer',
    required: false,
    default: 7,
    description: 'Spreading factor (7-12)'
  },
  cr: {
    type: 'integer',
    required: false,
    default: 5,
    description: 'Coding rate (5-8)'
  }
};

/**
 * RNodeMultiInterface configuration schema
 */
export const RNodeMultiInterfaceSchema: InterfaceSchema = {
  name: {
    type: 'string',
    required: false,
    default: 'RNodeMulti',
    description: 'Interface name'
  },
  port: {
    type: 'string',
    required: false,
    default: '/dev/ttyUSB0',
    description: 'Serial port device path'
  }
};

/**
 * PipeInterface configuration schema
 */
export const PipeInterfaceSchema: InterfaceSchema = {
  name: {
    type: 'string',
    required: false,
    default: 'Pipe',
    description: 'Interface name'
  },
  command: {
    type: 'string',
    required: true,
    description: 'External command to pipe data to/from'
  }
};
