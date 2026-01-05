"use strict";
/**
 *  @module config_object
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.parse = parse;
exports.asBoolean = asBoolean;
function parse(source) {
    var lines = source.split(/\r?\n/);
    var config = {};
    var currentSectionName = null;
    var currentSubsectionName = null;
    for (var _i = 0, lines_1 = lines; _i < lines_1.length; _i++) {
        var line = lines_1[_i];
        line = line.trim();
        if (line.length === 0 || line.startsWith("#") || line.startsWith(";")) {
            continue; // Skip empty lines and comments
        }
        // Section or subsection header
        if (line.startsWith("[") && line.endsWith("]")) {
            // in any case finish the current subsection if it exists
            if (currentSubsectionName !== null) {
                currentSubsectionName = null;
            }
            // check if the next is a subsection
            if (line.startsWith("[[") && line.endsWith("]]")) {
                // new subsection, but the current section remains
                currentSubsectionName = line.substring(2, line.length - 2).trim();
                config[currentSectionName][currentSubsectionName] = {};
            } // finish the current section
            else { // start new section
                currentSectionName = line.substring(1, line.length - 1).trim();
                config[currentSectionName] = {};
            }
        }
        else if (currentSectionName !== null) {
            var _a = parseKeyValueLine(line), k = _a[0], v = _a[1];
            if (currentSubsectionName !== null) {
                config[currentSectionName][currentSubsectionName][k] = v;
            }
            else {
                config[currentSectionName][k] = v;
            }
        }
        else {
            throw new Error("Key-value pair found outside of a section: ".concat(line));
        }
    }
    return config;
}
function parseKeyValueLine(line) {
    var separatorIndex = line.indexOf("=");
    if (separatorIndex === -1) {
        throw new Error("Invalid key-value line: ".concat(line));
    }
    var key = line.substring(0, separatorIndex).trim();
    var value = line
        .substring(separatorIndex + 1)
        .trim();
    return [key, value];
}
function asBoolean(value) {
    var val = value.toLowerCase();
    if (val === "true" || val === "1" || val === "yes") {
        return true;
    }
    else if (val === "false" || val === "0" || val === "no") {
        return false;
    }
    else {
        throw new Error("Cannot convert value to boolean: ".concat(value));
    }
}
