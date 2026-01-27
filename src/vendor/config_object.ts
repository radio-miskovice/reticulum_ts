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

// TypeScript implementation of config utilities from Reticulum

// This module provides functionality to parse configuration files
// in a format similar to INI files, supporting sections, subsections,
// and key-value pairs.
// It is approximate minumum implementation inspired by Python's configparser.
// This is because we need to parse configuration files originally written
// for Reticulum's Python implementation in that weird format chosen there.
//
// For the typescript implementation a better format like JSON or YAML would be
// preferable, but these formats would probably require a more user-friendly
// configuration editor to be viable for non-technical users.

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
        continue; // Skip empty lines and comments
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
    .replace(/[-\s]/g, '_'); // keys are case-insensitive and dashes/spaces become underscores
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
  const quot = firstLineValue.substring(0, 3); // """ or '''
  const afterQuotes = firstLineValue.substring(3); // Content after opening quotes
  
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
    const line = lines[i]; // Use original line, not trimmed
    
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
 * Legacy helper function for backwards compatibility
 */
export function booleanFrom(value: string | undefined): boolean {
  if (value === undefined) {
    return false;
  }
  const val = value.toLowerCase().trim();
  if (val === 'true' || val === '1' || val === 'yes' || val === 'on') {
    return true;
  } else if (val === 'false' || val === '0' || val === 'no' || val === 'off') {
    return false;
  } else {
    throw new Error(`Cannot convert value to boolean: ${value}`);
  }
}
