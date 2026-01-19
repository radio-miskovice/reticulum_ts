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

type ConfigItem = {
  [key: string]: any;
};

export function parseConfig(source: string) {
  let lines = source.split(/\r?\n/);
  let config: ConfigItem = {};
  let currentSectionName: string | undefined = undefined;
  let currentSubsectionName: string | undefined = undefined;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (line.length === 0 || line.startsWith("#") || line.startsWith(";")) {
      continue; // Skip empty lines and comments
    }
    // Section or subsection header
    if (line.startsWith("[") && line.endsWith("]")) {
      // in any case finish the current subsection if it exists

      currentSubsectionName = undefined;
      // check if the next is a subsection
      if (line.startsWith("[[") && line.endsWith("]]")) {
        // new subsection, but the current section remains
        currentSubsectionName = line.substring(2, line.length - 2).trim(); // keep case as-is for subsection names (they may be identifiers)
        config[currentSectionName!][currentSubsectionName] = {};
      } // finish the current section
      else {
        // start new section
        currentSectionName = line
          .substring(1, line.length - 1)
          .trim()
          .toLowerCase(); // section names are case-insensitive
        config[currentSectionName] = {};
      }
    } else if (currentSectionName !== undefined) {
      let [k, v] = parseKeyValueLine(line);
      if (currentSubsectionName !== undefined) {
        config[currentSectionName][currentSubsectionName][k] = v;
      } else {
        config[currentSectionName][k] = v;
      }
    } else {
      throw new Error(
        `Key-value pair found outside of a section: (line ${i + 1})${line}`
      );
    }
  }
  return config;
}

function parseKeyValueLine(line: string): [string, string | number | boolean] {
  let separatorIndex = line.indexOf("=");
  if (separatorIndex === -1) {
    throw new Error(`Invalid key-value line: ${line}`);
  }
  let key = line.substring(0, separatorIndex).trim().toLowerCase().replace(/  +/, " ").replace(/-| /g, "_"); // keys are case-insensitive and dashes are replaced with underscores
  let value: string | number | boolean = line
    .substring(separatorIndex + 1)
    .trim();
  return [key, value];
}

export function booleanFrom(value: string | undefined): boolean {
  if (value === undefined) {
    return false;
  }
  const val = value.toLowerCase();
  if (val === "true" || val === "1" || val === "yes") {
    return true;
  } else if (val === "false" || val === "0" || val === "no") {
    return false;
  } else {
    throw new Error(`Cannot convert value to boolean: ${value}`);
  }
}
