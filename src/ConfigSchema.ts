// MIT License
//
// Copyright (c) 2026 Jindrich Vavruska
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.

// Configuration schema definitions for all Reticulum configuration sections

import { ConfigObj } from "./vendor/config_object";
import { rnsLog, LogLevel } from "./RNS";

/**
 * Property type definitions for schema validation
 */
export type PropertyType =
  | "string"
  | "number"
  | "integer"
  | "boolean"
  | "array";

/**
 * Schema property definition
 */
export interface SchemaProperty {
  type: PropertyType;
  required?: boolean;
  default?: any;
  description?: string;
  arrayItemType?: PropertyType;
  target?: string;
  enum?: string[];  // Allowed values for string type
}

/**
 * Configuration schema
 */
export interface ConfigSchema {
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
 * @param {ConfigSchema} schema - The schema to validate against
 * @param {string} sectionName - Name of the section for error messages
 * @returns {ValidatedConfig} Validated configuration object
 * @throws {Error} If required properties are missing or types are invalid
 */
export function validateConfig(
  config: ConfigObj,
  schema: ConfigSchema,
  sectionName: string,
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
    const errorMsg = `${sectionName} configuration validation failed:\n  ${errors.join("\n  ")}`;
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
    throw new Error(
      `Expected ${prop.type} but got nested configuration object`,
    );
  }

  const strValue = String(value);

  switch (prop.type) {
    case "string":
      // Validate against enum if provided (case insensitive)
      if (prop.enum && prop.enum.length > 0) {
        const lowerValue = strValue.toLowerCase();
        const matchedEnum = prop.enum.find(e => e.toLowerCase() === lowerValue);
        if (!matchedEnum) {
          throw new Error(
            `Invalid value '${strValue}' for '${key}'. Must be one of: ${prop.enum.join(', ')}`
          );
        }
        return matchedEnum;  // Return the canonical enum value
      }
      return strValue;

    case "integer":
      const intVal = parseInt(strValue, 10);
      if (isNaN(intVal)) {
        throw new Error(`Cannot convert '${strValue}' to integer`);
      }
      return intVal;

    case "number":
      const numVal = parseFloat(strValue);
      if (isNaN(numVal)) {
        throw new Error(`Cannot convert '${strValue}' to number`);
      }
      return numVal;

    case "boolean":
      const lowerVal = strValue.toLowerCase().trim();
      if (
        lowerVal === "true" ||
        lowerVal === "1" ||
        lowerVal === "yes" ||
        lowerVal === "on"
      ) {
        return true;
      } else if (
        lowerVal === "false" ||
        lowerVal === "0" ||
        lowerVal === "no" ||
        lowerVal === "off"
      ) {
        return false;
      }
      throw new Error(`Cannot convert '${strValue}' to boolean`);

    case "array":
      // Parse comma-separated values
      const items = strValue
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      
      if (prop.arrayItemType) {
        return items.map((item, idx) => {
          try {
            return convertType(
              item,
              { type: prop.arrayItemType! },
              `${key}[${idx}]`,
            );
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
 * Validate a single section and return configuration object with target property names
 * @param {ConfigObj} section - The configuration section to validate
 * @param {ConfigSchema} schema - The schema to validate against
 * @param {string} [name] - Optional interface name for interface section validation
 * @returns {ValidatedConfig} Configuration object with keys from target properties
 * @throws {Error} If validation fails
 */
export function ValidateSection(
  section: ConfigObj,
  schema: ConfigSchema,
  name?: string,
): ValidatedConfig {
  let effectiveSchema: ConfigSchema;
  let sectionName: string;

  // Determine mode: interface section or regular section
  if (name && name.length > 0) {
    // Interface section mode
    sectionName = `Interface '${name}'`;

    // Read the 'type' option from the configuration
    const interfaceType = section.get("type");
    if (!interfaceType || typeof interfaceType !== "string") {
      const errorMsg = `${sectionName}: Missing required 'type' field`;
      rnsLog(errorMsg, LogLevel.ERROR);
      throw new Error(errorMsg);
    }

    // Load the appropriate schema from InterfaceSchemas
    const interfaceSchema = InterfaceSchemas.get(interfaceType);
    if (!interfaceSchema) {
      const errorMsg = `${sectionName}: Unknown interface type '${interfaceType}'`;
      rnsLog(errorMsg, LogLevel.ERROR);
      throw new Error(errorMsg);
    }

    // Merge CommonInterfaceSchema with the interface-specific schema
    effectiveSchema = { ...CommonInterfaceSchema, ...interfaceSchema };
  } else {
    // Regular section mode
    sectionName = "Section";
    effectiveSchema = schema;
  }

  // Validate the section using the effective schema
  const validated: ValidatedConfig = {};
  const errors: string[] = [];

  // Validate each property in the schema
  for (const [key, prop] of Object.entries(effectiveSchema)) {
    const value = section.get(key);

    // Check required properties
    if (prop.required && value === undefined) {
      errors.push(`Missing required property '${key}'`);
      continue;
    }

    // Skip if value is missing or is Python's None
    if (value === undefined || value === "None" || value === "none") {
      // Use default if value is missing (but not if it's explicitly None)
      if (value === undefined && prop.default !== undefined && prop.target) {
        validated[prop.target] = prop.default;
      }
      continue;
    }

    // Validate and convert type
    try {
      const convertedValue = convertType(value, prop, key);
      // Use target property name if defined, otherwise use original key
      const targetKey = prop.target || key;
      validated[targetKey] = convertedValue;
    } catch (e) {
      errors.push(`Invalid value for '${key}': ${(e as Error).message}`);
    }
  }

  // Copy the name parameter to the output object if interface mode and name is in schema
  if (name && name.length > 0 && effectiveSchema.name) {
    validated.name = name;
  }

  // Report validation errors
  if (errors.length > 0) {
    const errorMsg = `${sectionName} validation failed:\n  ${errors.join("\n  ")}`;
    rnsLog(errorMsg, LogLevel.ERROR);
    throw new Error(errorMsg);
  }

  return validated;
}

// ============================================================================
// Logging Schema
// ============================================================================

/**
 * Logging section configuration schema
 */
export const LoggingSchema: ConfigSchema = {
  loglevel: {
    type: "integer",
    required: false,
    default: 4,
    target: "loglevel",
    description:
      "Log level (0=Critical, 1=Error, 2=Warning, 3=Notice, 4=Info, 5=Verbose, 6=Debug, 7=Extreme)",
  },
};

// ============================================================================
// Reticulum Section Schema
// ============================================================================

/**
 * Reticulum core configuration schema
 */
export const ReticulumSchema: ConfigSchema = {
  share_instance: {
    type: "boolean",
    required: false,
    default: true,
    target: "shareInstance",
    description:
      "Whether this instance should be available as a shared instance for other local processes",
  },
  instance_name: {
    type: "string",
    required: false,
    default: "default",
    target: "localSocketPath",
    description:
      "Name identifier for the instance socket path (Unix-like systems only)",
  },
  shared_instance_type: {
    type: "string",
    required: false,
    target: "sharedInstanceType",
    description:
      "Transport mechanism for shared instance communication (tcp or unix)",
  },
  shared_instance_port: {
    type: "integer",
    required: false,
    default: 37428,
    target: "localInterfacePort",
    description: "TCP port number for shared instance data interface",
  },
  instance_control_port: {
    type: "integer",
    required: false,
    default: 37429,
    target: "localControlPort",
    description: "TCP port number for RPC control interface",
  },
  rpc_key: {
    type: "string",
    required: false,
    target: "rpcKey",
    description:
      "Authentication key for RPC connections (hexadecimal string)",
  },
  enable_transport: {
    type: "boolean",
    required: false,
    default: false,
    target: "transportEnabled",
    description: "Enable Transport mode to route traffic for other peers",
  },
  link_mtu_discovery: {
    type: "boolean",
    required: false,
    default: true,
    target: "linkMtuDiscovery",
    description: "Enable automatic MTU discovery for links",
  },
  enable_remote_management: {
    type: "boolean",
    required: false,
    default: false,
    target: "remoteManagementEnabled",
    description: "Allow remote management of this Reticulum instance",
  },
  remote_management_allowed: {
    type: "array",
    required: false,
    arrayItemType: "string",
    target: "remoteManagementAllowed",
    description:
      "Access Control List of identity hashes allowed to remotely manage this instance",
  },
  respond_to_probes: {
    type: "boolean",
    required: false,
    default: false,
    target: "allowProbes",
    description: "Whether to respond to network probe requests",
  },
  force_shared_instance_bitrate: {
    type: "integer",
    required: false,
    target: "forceSharedInstanceBitrate",
    description:
      "Override the bitrate reported by shared instance interface (testing/debugging)",
  },
  panic_on_interface_error: {
    type: "boolean",
    required: false,
    default: false,
    target: "panicOnInterfaceError",
    description:
      "Whether to terminate the entire Reticulum instance if any interface fails",
  },
  use_implicit_proof: {
    type: "boolean",
    required: false,
    default: true,
    target: "useImplicitProof",
    description:
      "Whether to use implicit proofs for packet delivery confirmation",
  },
};

// ============================================================================
// Interface Schemas
// ============================================================================

/**
 * Common interface configuration schema
 * Properties that are applicable to all interface types
 */
export const CommonInterfaceSchema: ConfigSchema = {
  name: {
    type: "string",
    required: false,
    target: "name",
    description: "Interface name",
  },
  type: {
    type: "string",
    required: true,
    target: "type",
    description: "Interface type",
  },
  enabled: {
    type: "boolean",
    required: false,
    default: true,
    target: "enabled",
    description: "Whether the interface is enabled",
  },
  mode: {
    type: "string",
    required: false,
    target: "mode",
    description: "Interface mode (FULL, POINT_TO_POINT, ACCESS_POINT, etc.)",
  },
  outgoing: {
    type: "boolean",
    required: false,
    target: "outgoing",
    description: "Whether the interface handles outgoing traffic",
  },
  ifac_size: {
    type: "integer",
    required: false,
    target: "ifacSize",
    description: "Size of Interface Access Control authentication data",
  },
  network_name: {
    type: "string",
    required: false,
    target: "ifacNetname",
    description: "Network name for Interface Access Control (IFAC)",
  },
  passphrase: {
    type: "string",
    required: false,
    target: "ifacNetkey",
    description: "Passphrase for Interface Access Control (IFAC)",
  },
  pass_phrase: {
    type: "string",
    required: false,
    target: "ifacNetkey",
    description: "Passphrase for Interface Access Control (IFAC)",
  },
  bitrate: {
    type: "integer",
    required: false,
    target: "configuredBitrate",
    description: "Configured interface bitrate in bits per second",
  },
  announce_cap: {
    type: "integer",
    required: false,
    target: "announceCap",
    description: "Maximum number of announces to hold in the announce queue",
  },
  ingress_control: {
    type: "boolean",
    required: false,
    default: true,
    target: "ingressControl",
    description: "Whether to enable ingress traffic control",
  },
  ic_max_held_announces: {
    type: "integer",
    required: false,
    target: "icMaxHeldAnnounces",
    description: "Maximum number of held announces",
  },
  ic_burst_hold: {
    type: "integer",
    required: false,
    target: "icBurstHold",
    description: "Time to hold announces during burst detection (seconds)",
  },
  ic_burst_freq_new: {
    type: "integer",
    required: false,
    target: "icBurstFreqNew",
    description: "Frequency threshold for new announce bursts",
  },
  ic_burst_freq: {
    type: "integer",
    required: false,
    target: "icBurstFreq",
    description: "Frequency threshold for announce bursts",
  },
  ic_new_time: {
    type: "integer",
    required: false,
    target: "icNewTime",
    description: 'Time window for considering an announce as "new" (seconds)',
  },
  ic_burst_penalty: {
    type: "integer",
    required: false,
    target: "icBurstPenalty",
    description: "Penalty time applied when burst is detected (seconds)",
  },
  ic_held_release_interval: {
    type: "integer",
    required: false,
    target: "icHeldReleaseInterval",
    description: "Interval at which held announces are released (seconds)",
  },
};

/**
 * AutoInterface configuration schema
 */
export const AutoInterfaceSchema: ConfigSchema = {
  group_id: {
    type: "string",
    required: false,
    default: "reticulum",
    target: "groupId",
    description: "Multicast group ID for peer discovery",
  },
  discovery_scope: {
    type: "string",
    required: false,
    default: "link",
    target: "discoveryScope",
    description:
      "IPv6 multicast scope (link, admin, site, organisation, global)",
  },
  discovery_port: {
    type: "integer",
    required: false,
    target: "discoveryPort",
    description: "UDP port for multicast peer discovery",
  },
  multicast_address_type: {
    type: "string",
    required: false,
    default: "temporary",
    target: "multicastAddressType",
    description: "Multicast address type (permanent, temporary)",
  },
  data_port: {
    type: "integer",
    required: false,
    target: "dataPort",
    description: "UDP port for data transmission",
  },
  devices: {
    type: "array",
    required: false,
    arrayItemType: "string",
    target: "devices",
    description: "List of allowed network interfaces",
  },
  ignored_devices: {
    type: "array",
    required: false,
    arrayItemType: "string",
    target: "ignoredDevices",
    description: "List of network interfaces to ignore",
  },
  configured_bitrate: {
    type: "integer",
    required: false,
    target: "configuredBitrate",
    description: "Configured interface bitrate in bits per second",
  },
};

/**
 * AX25KISSInterface configuration schema
 */
export const AX25KISSInterfaceSchema: ConfigSchema = {
  carrier: {
    type: "string",
    required: false,
    enum: ["tcp", "serial"],
    target: "carrier",
    description: "Connection type: 'tcp' for network, 'serial' for USB/UART (auto-detected if not specified)",
  },
  preamble: {
    type: "integer",
    required: false,
    default: 350,
    target: "preamble",
    description: "Transmit preamble (key-up) time in milliseconds",
  },
  txtail: {
    type: "integer",
    required: false,
    default: 20,
    target: "txtail",
    description: "Transmit tail time in milliseconds",
  },
  persistence: {
    type: "integer",
    required: false,
    default: 64,
    target: "persistence",
    description: "Carrier sense persistence parameter (0-255)",
  },
  slottime: {
    type: "integer",
    required: false,
    default: 20,
    target: "slottime",
    description: "Slot time (inter-frame delay) in milliseconds",
  },
  flow_control: {
    type: "boolean",
    required: false,
    default: false,
    target: "flowControl",
    description: "Enable flow control for TNC communication",
  },
  host: {
    type: "string",
    required: false,
    default: "localhost",
    target: "host",
    description: "TCP hostname or IP address for KISS TNC connection (TCP mode)",
  },
  port: {
    type: "integer",
    required: false,
    default: 8001,
    target: "port",
    description: "TCP port for KISS TNC connection (TCP mode)",
  },
  serialport: {
    type: "string",
    required: false,
    target: "serialport",
    description: "Serial port device path (Serial mode, e.g., /dev/ttyUSB0, COM3)",
  },
  speed: {
    type: "integer",
    required: false,
    default: 115200,
    target: "speed",
    description: "Serial port baud rate (Serial mode)",
  },
  callsign: {
    type: "string",
    required: false,
    default: "",
    target: "callsign",
    description:
      "Amateur radio callsign for AX.25 source address (3-6 characters)",
  },
  ssid: {
    type: "integer",
    required: false,
    default: -1,
    target: "ssid",
    description: "AX.25 SSID (Secondary Station Identifier, 0-15)",
  },
};

/**
 * KISSInterface configuration schema
 */
export const KISSInterfaceSchema: ConfigSchema = {
  carrier: {
    type: "string",
    required: false,
    enum: ["serial", "tcp"],
    target: "carrier",
    description: "Physical carrier type (serial or tcp). Auto-detected if not specified.",
  },
  serialport: {
    type: "string",
    required: false,
    target: "serialport",
    description: "Serial port device path (e.g., /dev/ttyUSB0, COM3). Implies carrier=serial.",
  },
  host: {
    type: "string",
    required: false,
    target: "host",
    description: "TCP host address for TCP carrier. Implies carrier=tcp.",
  },
  port: {
    type: "string",
    required: false,
    target: "port",
    description: "Port number (TCP) or serial device path. Can be numeric (TCP) or device path (serial).",
  },
  speed: {
    type: "integer",
    required: false,
    target: "speed",
    description: "Connection speed. For serial: baud rate (implies carrier=serial). For TCP: not used.",
  },
  databits: {
    type: "integer",
    required: false,
    default: 8,
    target: "databits",
    description: "Number of data bits (5, 6, 7, or 8)",
  },
  parity: {
    type: "string",
    required: false,
    default: "N",
    target: "parity",
    description: "Parity checking (N=none, E=even, O=odd)",
  },
  stopbits: {
    type: "integer",
    required: false,
    default: 1,
    target: "stopbits",
    description: "Number of stop bits (1 or 2)",
  },
  preamble: {
    type: "integer",
    required: false,
    default: 350,
    target: "preamble",
    description: "Transmit preamble (key-up) time in milliseconds",
  },
  txtail: {
    type: "integer",
    required: false,
    default: 20,
    target: "txtail",
    description: "Transmit tail time in milliseconds",
  },
  persistence: {
    type: "integer",
    required: false,
    default: 64,
    target: "persistence",
    description: "Carrier sense persistence parameter (0-255)",
  },
  slottime: {
    type: "integer",
    required: false,
    default: 20,
    target: "slottime",
    description: "Slot time (inter-frame delay) in milliseconds",
  },
  flow_control: {
    type: "boolean",
    required: false,
    default: false,
    target: "flowControl",
    description: "Enable flow control for TNC communication",
  },
  id_interval: {
    type: "integer",
    required: false,
    target: "idInterval",
    description: "Beacon interval in seconds for station identification",
  },
  id_callsign: {
    type: "string",
    required: false,
    default: "",
    target: "idCallsign",
    description: "Callsign or identification data for periodic beacon",
  },
};

/**
 * LocalClientInterface configuration schema
 */
export const LocalClientInterfaceSchema: ConfigSchema = {
  target_port: {
    type: "integer",
    required: false,
    target: "targetPort",
    description: "TCP port to connect to (for local connections)",
  },
  socket_path: {
    type: "string",
    required: false,
    target: "socketPath",
    description: "Unix socket path (if AF_UNIX is supported)",
  },
};

/**
 * LocalServerInterface configuration schema
 */
export const LocalServerInterfaceSchema: ConfigSchema = {
  bind_port: {
    type: "integer",
    required: false,
    target: "bindPort",
    description: "TCP port to bind to for accepting client connections",
  },
  socket_path: {
    type: "string",
    required: false,
    target: "socketPath",
    description: "Unix socket path to bind to (if AF_UNIX is supported)",
  },
};

/**
 * TCPClientInterface configuration schema
 */
export const TCPClientInterfaceSchema: ConfigSchema = {
  host: {
    type: "string",
    required: false,
    default: "localhost",
    target: "host",
    description: "Target host to connect to",
  },
  port: {
    type: "integer",
    required: false,
    default: 5000,
    target: "port",
    description: "Target port to connect to",
  },
};

/**
 * TCPServerInterface configuration schema
 */
export const TCPServerInterfaceSchema: ConfigSchema = {
  address: {
    type: "string",
    required: false,
    default: "0.0.0.0",
    target: "address",
    description: "Bind address",
  },
  port: {
    type: "integer",
    required: false,
    default: 5000,
    target: "port",
    description: "Bind port",
  },
};

/**
 * SerialInterface configuration schema
 */
export const SerialInterfaceSchema: ConfigSchema = {
  port: {
    type: "string",
    required: true,
    target: "port",
    description: "Serial port device path (e.g., /dev/ttyUSB0, COM1)",
  },
  speed: {
    type: "integer",
    required: false,
    default: 9600,
    target: "speed",
    description: "Baud rate",
  },
  databits: {
    type: "integer",
    required: false,
    default: 8,
    target: "databits",
    description: "Number of data bits",
  },
  parity: {
    type: "string",
    required: false,
    default: "N",
    target: "parity",
    description: "Parity (N=none, E=even, O=odd)",
  },
  stopbits: {
    type: "integer",
    required: false,
    default: 1,
    target: "stopbits",
    description: "Number of stop bits",
  },
};

/**
 * RNodeInterface configuration schema
 */
export const RNodeInterfaceSchema: ConfigSchema = {
  port: {
    type: "string",
    required: false,
    default: "/dev/ttyUSB0",
    target: "port",
    description: "Connection string: serial path (/dev/ttyUSB0), tcp://host:port, or ble://name/address",
  },
  frequency: {
    type: "integer",
    required: false,
    default: 867000000,
    target: "frequency",
    description: "Operating frequency in Hz (137 MHz - 3 GHz)",
  },
  bandwidth: {
    type: "integer",
    required: false,
    default: 125000,
    target: "bandwidth",
    description: "Bandwidth in Hz",
  },
  txpower: {
    type: "integer",
    required: false,
    default: 14,
    target: "txpower",
    description: "TX power in dBm",
  },
  sf: {
    type: "integer",
    required: false,
    default: 7,
    target: "sf",
    description: "Spreading factor (7-12)",
  },
  cr: {
    type: "integer",
    required: false,
    default: 5,
    target: "cr",
    description: "Coding rate (5-8)",
  },
};

/**
 * RNodeMultiInterface configuration schema
 * 
 * Note: Sub-interface configuration is expected as a nested array structure.
 * Each sub-interface should have: name, frequency, bandwidth, txpower, sf, cr, flowControl.
 * The actual parsing of sub-interface nested configurations should be handled
 * by the RNodeMultiInterface constructor, as ConfigSchema doesn't support
 * complex nested object validation for array items.
 */
export const RNodeMultiInterfaceSchema: ConfigSchema = {
  port: {
    type: "string",
    required: false,
    default: "/dev/ttyUSB0",
    target: "port",
    description: "Connection string: serial path (/dev/ttyUSB0), tcp://host:port, or ble://name/address",
  },
  // Note: subinterfaces configuration is parsed manually in constructor
  // Expected format: config should contain nested sections for each sub-interface
};

/**
 * PipeInterface configuration schema
 */
export const PipeInterfaceSchema: ConfigSchema = {
  command: {
    type: "string",
    required: true,
    target: "command",
    description: "External command to pipe data to/from",
  },
  respawn_delay: {
    type: "number",
    required: false,
    target: "respawn_delay",
    description: "Delay in seconds before attempting to respawn a terminated subprocess",
  },
};

/**
 * UDPInterface configuration schema
 */
export const UDPInterfaceSchema: ConfigSchema = {
  address: {
    type: "string",
    required: false,
    target: "bindAddress",
    description: "IP address to bind to (overrides interface parameter)",
  },
  interface: {
    type: "string",
    required: false,
    target: "interface",
    description: "Network interface name to use (e.g., 'eth0', 'wlan0')",
  },
  port: {
    type: "integer",
    required: true,
    target: "bindPort",
    description: "UDP port to listen on",
  },
  forward_ip: {
    type: "string",
    required: true,
    target: "forwardAddress",
    description: "Broadcast or multicast IP address to send to",
  },
  forward_port: {
    type: "integer",
    required: false,
    target: "forwardPort",
    description: "UDP port to forward to (defaults to listen port)",
  },
};

/**
 * I2PInterface configuration schema
 */
export const I2PInterfaceSchema: ConfigSchema = {
  storagepath: {
    type: "string",
    required: false,
    target: "storagepath",
    description: "Path to RNS storage directory",
  },
  peers: {
    type: "array",
    required: false,
    arrayItemType: "string",
    target: "peers",
    description: "List of I2P destination addresses to connect to",
  },
  connectable: {
    type: "boolean",
    required: false,
    default: false,
    target: "connectable",
    description: "Whether to accept incoming I2P connections",
  },
  ifac_size: {
    type: "integer",
    required: false,
    default: 16,
    target: "ifacSize",
    description: "Interface Access Control size",
  },
  ifac_netname: {
    type: "string",
    required: false,
    target: "ifacNetname",
    description: "Interface Access Control network name",
  },
  ifac_netkey: {
    type: "string",
    required: false,
    target: "ifacNetkey",
    description: "Interface Access Control network key",
  },
};

/**
 * Map of interface types to their schemas
 */
export const InterfaceSchemas = new Map<string, ConfigSchema>([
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

/**
 * Get schema for a specific interface type
 * @param {string} interfaceType - The interface type name
 * @returns {ConfigSchema | undefined} The schema or undefined if not found
 */
export function getInterfaceSchema(
  interfaceType: string,
): ConfigSchema | undefined {
  return InterfaceSchemas.get(interfaceType);
}
