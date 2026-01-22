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

import * as fs from "fs";
import * as path from "path";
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
// Schema Loader
// ============================================================================

/**
 * Load a schema from a JSON file
 * @param {string} schemaName - Name of the schema file (without .json extension)
 * @returns {ConfigSchema} The loaded schema
 */
function loadSchema(schemaName: string): ConfigSchema {
  const schemaPath = path.join(__dirname, "schemas", `${schemaName}.json`);
  try {
    const schemaContent = fs.readFileSync(schemaPath, "utf-8");
    return JSON.parse(schemaContent) as ConfigSchema;
  } catch (error) {
    rnsLog(
      `Failed to load schema ${schemaName}: ${(error as Error).message}`,
      LogLevel.ERROR
    );
    throw error;
  }
}

// ============================================================================
// Core Schemas (Logging & Reticulum)
// ============================================================================

/**
 * Logging section configuration schema
 */
export const LoggingSchema: ConfigSchema = loadSchema("LoggingSchema");

/**
 * Reticulum core configuration schema
 */
export const ReticulumSchema: ConfigSchema = loadSchema("ReticulumSchema");

// ============================================================================
// Common Interface Schema
// ============================================================================

/**
 * Common interface configuration schema (shared by all interfaces)
 */
export const CommonInterfaceSchema: ConfigSchema = loadSchema("CommonInterfaceSchema");

// ============================================================================
// Interface-Specific Schemas
// ============================================================================

/**
 * AutoInterface configuration schema
 */
export const AutoInterfaceSchema: ConfigSchema = loadSchema("AutoInterfaceSchema");

/**
 * AX25KISSInterface configuration schema
 */
export const AX25KISSInterfaceSchema: ConfigSchema = loadSchema("AX25KISSInterfaceSchema");

/**
 * KISSInterface configuration schema
 */
export const KISSInterfaceSchema: ConfigSchema = loadSchema("KISSInterfaceSchema");

/**
 * LocalClientInterface configuration schema
 */
export const LocalClientInterfaceSchema: ConfigSchema = loadSchema("LocalClientInterfaceSchema");

/**
 * LocalServerInterface configuration schema
 */
export const LocalServerInterfaceSchema: ConfigSchema = loadSchema("LocalServerInterfaceSchema");

/**
 * TCPClientInterface configuration schema
 */
export const TCPClientInterfaceSchema: ConfigSchema = loadSchema("TCPClientInterfaceSchema");

/**
 * TCPServerInterface configuration schema
 */
export const TCPServerInterfaceSchema: ConfigSchema = loadSchema("TCPServerInterfaceSchema");

/**
 * SerialInterface configuration schema
 */
export const SerialInterfaceSchema: ConfigSchema = loadSchema("SerialInterfaceSchema");

/**
 * RNodeInterface configuration schema
 */
export const RNodeInterfaceSchema: ConfigSchema = loadSchema("RNodeInterfaceSchema");

/**
 * RNodeMultiInterface configuration schema
 * Note: ConfigSchema doesn't support complex nested object validation for array items.
 * The subinterfaces array structure is parsed manually in RNodeMultiInterface constructor.
 */
export const RNodeMultiInterfaceSchema: ConfigSchema = loadSchema("RNodeMultiInterfaceSchema");

/**
 * PipeInterface configuration schema
 */
export const PipeInterfaceSchema: ConfigSchema = loadSchema("PipeInterfaceSchema");

/**
 * UDPInterface configuration schema
 */
export const UDPInterfaceSchema: ConfigSchema = loadSchema("UDPInterfaceSchema");

/**
 * I2PInterface configuration schema
 */
export const I2PInterfaceSchema: ConfigSchema = loadSchema("I2PInterfaceSchema");

// ============================================================================
// Interface Schema Registry
// ============================================================================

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
