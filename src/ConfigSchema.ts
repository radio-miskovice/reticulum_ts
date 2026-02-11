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
import { rnsLog, LogLevel } from "./RNS";

/*********************************************************************************
 * 
 * TypeScript implementation of config utilities from Reticulum
 * This module provides functionality to parse configuration files
 * in a format similar to INI files, supporting sections, subsections,
 * and key-value pairs.
 * It is approximate minimum implementation inspired by Python's configparser.
 * This is because we need to parse configuration files originally written
 * for Reticulum's Python implementation in the original format.
 *
 * For the typescript implementation a better format like JSON or YAML would be
 * preferable, but these formats would probably require a more user-friendly
 * configuration editor to be viable for non-technical users.
 *********************************************************************************/

/**
 *  @module config_object
 */

type ConfigValue = string | ConfigObj;

/**
 * ConfigObj class matching Python's ConfigObj functionality
 * Supports nested configurations and type conversion methods
 */
export class ConfigObj extends Map<string, ConfigValue> {
  /**
   * Creates a new ConfigObj instance
   * @param source Optional configuration source string to parse
   */
  constructor(source?: string) {
    super();
    if (source) {
      this.parse(source);
    }
  }

  /**
   * Parse a configuration string and populate this ConfigObj
   * @param source Configuration source string in INI format
   */
  parse(source: string): void {
    const lines = source.split(/\r?\n/);
    let currentSection: ConfigObj | undefined = undefined;
    let currentSectionName: string | undefined = undefined;
    let currentSubsection: ConfigObj | undefined = undefined;
    let currentSubsectionName: string | undefined = undefined;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line.length === 0 || line.startsWith('#') || line.startsWith(';')) {
        continue;  // Skip empty lines and comments
      }

       // Section or subsection header
      if (line.startsWith('[') && line.endsWith(']')) {
         // Subsection [[name]]
        if (line.startsWith('[[') && line.endsWith(']]')) {
          if (!currentSection) {
            throw new Error(`Subsection found outside of section: (line ${i + 1}) ${line}`);
          }
          currentSubsectionName = line.substring(2, line.length - 2).trim();
          currentSubsection = new ConfigObj();
          currentSection.set(currentSubsectionName, currentSubsection);
        }
         // Section [name]
        else {
          currentSectionName = line.substring(1, line.length - 1).trim().toLowerCase();
          currentSection = new ConfigObj();
          currentSubsection = undefined;
          currentSubsectionName = undefined;
          this.set(currentSectionName, currentSection);
        }
      } else if (currentSection !== undefined) {
        const [key, rawValue] = parseKeyValueLine(line);
        const target = currentSubsection || currentSection;
        
         // Check for multiline value (triple quotes)
        if (rawValue.startsWith('"""') || rawValue.startsWith("'''")) {
          const result = parseMultilineValue(rawValue, lines, i);
          target.set(key, result.value);
          i = result.newIndex;
        } else {
          target.set(key, rawValue);
        }
      } else {
        throw new Error(`Key-value pair found outside of section: (line ${i + 1}) ${line}`);
      }
    }
  }

  /**
   * Get a value as a boolean
   * Accepts: "true", "1", "yes", "on" (case-insensitive) -> true
   * Accepts: "false", "0", "no", "off" (case-insensitive) -> false
   */
  asBool(key: string): boolean {
    const value = this.get(key);
    if (value === undefined) {
      throw new Error(`Key not found: ${key}`);
    }
    if (typeof value === 'boolean') {
      return value;
    }
    if (typeof value === 'number') {
      return value !== 0;
    }
    const val = String(value).toLowerCase().trim();
    if (val === 'true' || val === '1' || val === 'yes' || val === 'on') {
      return true;
    } else if (val === 'false' || val === '0' || val === 'no' || val === 'off') {
      return false;
    }
    throw new Error(`Cannot convert value to boolean: ${value}`);
  }

  /**
   * Get a value as an integer
   */
  asInt(key: string): number {
    const value = this.get(key);
    if (value === undefined) {
      throw new Error(`Key not found: ${key}`);
    }
    const num = parseInt(String(value), 10);
    if (isNaN(num)) {
      throw new Error(`Invalid literal for int(): ${value}`);
    }
    return num;
  }

  /**
   * Get a value as a float
   */
  asFloat(key: string): number {
    const value = this.get(key);
    if (value === undefined) {
      throw new Error(`Key not found: ${key}`);
    }
    const num = parseFloat(String(value));
    if (isNaN(num)) {
      throw new Error(`Invalid literal for float(): ${value}`);
    }
    return num;
  }

  /**
   * Check if a key exists (Python "in" operator)
   */
  contains(key: string): boolean {
    return this.has(key);
  }

  /**
   * Get a nested ConfigObj section
   */
  getSection(key: string): ConfigObj | undefined {
    const value = this.get(key);
    if (value instanceof ConfigObj) {
      return value;
    }
    return undefined;
  }

  /**
   * Get value as a list (array of strings)
   * Parses comma-separated values
   */
  asList(key: string): string[] {
    const value = this.get(key);
    if (value === undefined) {
      return [];
    }
    if (typeof value === 'string') {
      return value.split(',').map(s => s.trim()).filter(s => s.length > 0);
    }
    return [];
  }
}

/**
 * Legacy type alias for backwards compatibility
 */
export type ConfigItem = ConfigObj | { [key: string]: any };

/**
 * Parse configuration source string and return a ConfigObj
 * @param source Configuration source string in INI format
 * @returns Parsed ConfigObj instance
 */
export function parseConfig(source: string): ConfigObj {
  return new ConfigObj(source);
}

function parseKeyValueLine(line: string): [string, string] {
  const separatorIndex = line.indexOf('=');
  if (separatorIndex === -1) {
    throw new Error(`Invalid key-value line: ${line}`);
  }
  const key = line
    .substring(0, separatorIndex)
    .trim()
    .toLowerCase()
    .replace(/  +/g, ' ')
    .replace(/[-\s]/g, '_');  // keys are case-insensitive and dashes/spaces become underscores
  const value = line.substring(separatorIndex + 1).trim();
  return [key, value];
}

/**
 * Parse a multiline value enclosed in triple quotes (""" or ''')
 * Similar to Python configobj's _multiline() method
 * @param firstLineValue The value portion of the first line (starts with triple quotes)
 * @param lines All lines from the config file
 * @param currentIndex Current line index
 * @returns Object with the parsed value and new index
 */
function parseMultilineValue(
  firstLineValue: string,
  lines: string[],
  currentIndex: number
): { value: string; newIndex: number } {
  const quot = firstLineValue.substring(0, 3);  // """ or '''
  const afterQuotes = firstLineValue.substring(3);  // Content after opening quotes
  
   // Check if closing triple quote is on the same line
  const closingQuotePos = afterQuotes.indexOf(quot);
  if (closingQuotePos !== -1) {
     // Single line triple quote: """value"""
     // Extract content between the quotes
    const value = afterQuotes.substring(0, closingQuotePos);
    return { value, newIndex: currentIndex };
  }
  
   // Multi-line case: continue reading until we find the closing triple quote
  let newValue = afterQuotes;
  const maxLine = lines.length - 1;
  let i = currentIndex;
  
  while (i < maxLine) {
    i++;
    const line = lines[i];  // Use original line, not trimmed
    
    if (line.indexOf(quot) === -1) {
       // No closing quote on this line, add it to the value
      newValue += '\n' + line;
    } else {
       // Found the closing quote - extract content before it
      const quotePos = line.indexOf(quot);
      const finalContent = line.substring(0, quotePos);
      newValue += '\n' + finalContent;
      return { value: newValue, newIndex: i };
    }
  }
  
   // Reached end of file without finding closing quote
  throw new Error(`Multiline value not closed: missing closing ${quot} starting at line ${currentIndex + 1}`);
}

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

  // First pass: Validate all keys present in config
  for (const [key, value] of config) {
    // Skip nested ConfigObj sections
    if (value instanceof ConfigObj) {
      continue;
    }

    // Check if key exists in schema
    const prop = schema[key];
    if (!prop) {
      errors.push(`Unknown configuration property '${key}'`);
      continue;
    }

    // Validate and convert type
    try {
      // Use target property name if defined, otherwise use original key
      const targetKey = prop.target || key;
      result[targetKey] = convertType(value, prop, key);
    } catch (e) {
      errors.push(`Invalid value for '${key}': ${(e as Error).message}`);
    }
  }

  // Second pass: Check for missing required properties and apply defaults
  for (const [key, prop] of Object.entries(schema)) {
    // Check if property was processed in first pass (use target if defined)
    const targetKey = prop.target || key;
    if (targetKey in result) {
      continue;
    }

    // Check required properties
    if (prop.required) {
      errors.push(`Missing required property '${key}'`);
      continue;
    }

    // Apply default if provided
    if (prop.default !== undefined) {
      result[targetKey] = prop.default;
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

  // First pass: Validate all keys present in config
  for (const [key, value] of section) {
    // Skip nested ConfigObj sections
    if (value instanceof ConfigObj) {
      continue;
    }

    // Skip if value is Python's None
    if (value === "None" || value === "none") {
      continue;
    }

    // Check if key exists in schema
    const prop = effectiveSchema[key];
    if (!prop) {
      errors.push(`Unknown configuration property '${key}'`);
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

  // Second pass: Check for missing required properties and apply defaults
  for (const [key, prop] of Object.entries(effectiveSchema)) {
    // Check if property was processed in first pass (use target if defined)
    const targetKey = prop.target || key;
    if (targetKey in validated) {
      continue;
    }

    // Check required properties
    if (prop.required) {
      errors.push(`Missing required property '${key}'`);
      continue;
    }

    // Apply default if provided
    if (prop.default !== undefined && prop.target) {
      validated[prop.target] = prop.default;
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
  ["autointerface", AutoInterfaceSchema],
  ["ax25kissinterface", AX25KISSInterfaceSchema],
  ["kissinterface", KISSInterfaceSchema],
  ["localclientinterface", LocalClientInterfaceSchema],
  ["localserverinterface", LocalServerInterfaceSchema],
  ["tcpclientinterface", TCPClientInterfaceSchema],
  ["tcpserverinterface", TCPServerInterfaceSchema],
  ["backboneinterface", TCPServerInterfaceSchema],
  ["backboneclientinterface", TCPClientInterfaceSchema],
  ["serialinterface", SerialInterfaceSchema],
  ["rnodeinterface", RNodeInterfaceSchema],
  ["rnodemultiinterface", RNodeMultiInterfaceSchema],
  ["pipeinterface", PipeInterfaceSchema],
  ["udpinterface", UDPInterfaceSchema],
  ["i2pinterface", I2PInterfaceSchema],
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
