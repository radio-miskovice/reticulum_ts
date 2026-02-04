/*
 * Reticulum License
 *
 * Copyright (c) 2016-2025 Mark Qvist
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * - The Software shall not be used in any kind of system which includes amongst
 *   its functions the ability to purposefully do harm to human beings.
 *
 * - The Software shall not be used, directly or indirectly, in the creation of
 *   an artificial intelligence, machine learning or language model training
 *   dataset, including but not limited to any use that contributes to the
 *   training or development of such a model or algorithm.
 *
 * - The above copyright notice and this permission notice shall be included in
 *   all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

/**
 * RNode Hardware Model Specifications
 * 
 * This module contains hardware specifications for various RNode models,
 * including frequency ranges, maximum transmit power, and radio chip information.
 * 
 * Based on the models table from RNS/Utilities/rnodeconf.py
 */

/**
 * RNode model specification
 */
export interface RNodeModel {
  /** Minimum frequency in Hz */
  minFreq: number;
  /** Maximum frequency in Hz */
  maxFreq: number;
  /** Maximum transmit power in dBm */
  maxTxPower: number;
  /** Human-readable frequency range description */
  description: string;
  /** Firmware filename for this model */
  firmwareFile: string | null;
  /** Radio chip model (e.g., SX1278, SX1262) */
  chipName: string;
}

/**
 * RNode hardware models database
 * Key: Board/model ID (as reported by CMD_BOARD)
 * Value: Model specifications
 */
export const RNODE_MODELS: Record<number, RNodeModel> = {
  0xA4: {
    minFreq: 410000000,
    maxFreq: 525000000,
    maxTxPower: 14,
    description: "410 - 525 MHz",
    firmwareFile: "rnode_firmware.hex",
    chipName: "SX1278"
  },
  0xA9: {
    minFreq: 820000000,
    maxFreq: 1020000000,
    maxTxPower: 17,
    description: "820 - 1020 MHz",
    firmwareFile: "rnode_firmware.hex",
    chipName: "SX1276"
  },
  0xA1: {
    minFreq: 410000000,
    maxFreq: 525000000,
    maxTxPower: 22,
    description: "410 - 525 MHz",
    firmwareFile: "rnode_firmware_t3s3.zip",
    chipName: "SX1268"
  },
  0xA6: {
    minFreq: 820000000,
    maxFreq: 1020000000,
    maxTxPower: 22,
    description: "820 - 960 MHz",
    firmwareFile: "rnode_firmware_t3s3.zip",
    chipName: "SX1262"
  },
  0xA5: {
    minFreq: 410000000,
    maxFreq: 525000000,
    maxTxPower: 17,
    description: "410 - 525 MHz",
    firmwareFile: "rnode_firmware_t3s3_sx127x.zip",
    chipName: "SX1278"
  },
  0xAA: {
    minFreq: 820000000,
    maxFreq: 1020000000,
    maxTxPower: 17,
    description: "820 - 960 MHz",
    firmwareFile: "rnode_firmware_t3s3_sx127x.zip",
    chipName: "SX1276"
  },
  0xAC: {
    minFreq: 2400000000,
    maxFreq: 2500000000,
    maxTxPower: 20,
    description: "2.4 - 2.5 GHz",
    firmwareFile: "rnode_firmware_t3s3_sx1280_pa.zip",
    chipName: "SX1280"
  },
  0xA2: {
    minFreq: 410000000,
    maxFreq: 525000000,
    maxTxPower: 17,
    description: "410 - 525 MHz",
    firmwareFile: "rnode_firmware_ng21.zip",
    chipName: "SX1278"
  },
  0xA7: {
    minFreq: 820000000,
    maxFreq: 1020000000,
    maxTxPower: 17,
    description: "820 - 1020 MHz",
    firmwareFile: "rnode_firmware_ng21.zip",
    chipName: "SX1276"
  },
  0xA3: {
    minFreq: 410000000,
    maxFreq: 525000000,
    maxTxPower: 17,
    description: "410 - 525 MHz",
    firmwareFile: "rnode_firmware_ng20.zip",
    chipName: "SX1278"
  },
  0xA8: {
    minFreq: 820000000,
    maxFreq: 1020000000,
    maxTxPower: 17,
    description: "820 - 1020 MHz",
    firmwareFile: "rnode_firmware_ng20.zip",
    chipName: "SX1276"
  },
  0xB3: {
    minFreq: 420000000,
    maxFreq: 520000000,
    maxTxPower: 17,
    description: "420 - 520 MHz",
    firmwareFile: "rnode_firmware_lora32v20.zip",
    chipName: "SX1278"
  },
  0xB8: {
    minFreq: 850000000,
    maxFreq: 950000000,
    maxTxPower: 17,
    description: "850 - 950 MHz",
    firmwareFile: "rnode_firmware_lora32v20.zip",
    chipName: "SX1276"
  },
  0xB4: {
    minFreq: 420000000,
    maxFreq: 520000000,
    maxTxPower: 17,
    description: "420 - 520 MHz",
    firmwareFile: "rnode_firmware_lora32v21.zip",
    chipName: "SX1278"
  },
  0xB9: {
    minFreq: 850000000,
    maxFreq: 950000000,
    maxTxPower: 17,
    description: "850 - 950 MHz",
    firmwareFile: "rnode_firmware_lora32v21.zip",
    chipName: "SX1276"
  },
  0x04: {
    minFreq: 420000000,
    maxFreq: 520000000,
    maxTxPower: 17,
    description: "420 - 520 MHz",
    firmwareFile: "rnode_firmware_lora32v21_tcxo.zip",
    chipName: "SX1278"
  },
  0x09: {
    minFreq: 850000000,
    maxFreq: 950000000,
    maxTxPower: 17,
    description: "850 - 950 MHz",
    firmwareFile: "rnode_firmware_lora32v21_tcxo.zip",
    chipName: "SX1276"
  },
  0xBA: {
    minFreq: 420000000,
    maxFreq: 520000000,
    maxTxPower: 17,
    description: "420 - 520 MHz",
    firmwareFile: "rnode_firmware_lora32v10.zip",
    chipName: "SX1278"
  },
  0xBB: {
    minFreq: 850000000,
    maxFreq: 950000000,
    maxTxPower: 17,
    description: "850 - 950 MHz",
    firmwareFile: "rnode_firmware_lora32v10.zip",
    chipName: "SX1276"
  },
  0xC4: {
    minFreq: 420000000,
    maxFreq: 520000000,
    maxTxPower: 17,
    description: "420 - 520 MHz",
    firmwareFile: "rnode_firmware_heltec32v2.zip",
    chipName: "SX1278"
  },
  0xC9: {
    minFreq: 850000000,
    maxFreq: 950000000,
    maxTxPower: 17,
    description: "850 - 950 MHz",
    firmwareFile: "rnode_firmware_heltec32v2.zip",
    chipName: "SX1276"
  },
  0xC5: {
    minFreq: 420000000,
    maxFreq: 520000000,
    maxTxPower: 22,
    description: "420 - 520 MHz",
    firmwareFile: "rnode_firmware_heltec32v3.zip",
    chipName: "SX1268"
  },
  0xCA: {
    minFreq: 850000000,
    maxFreq: 950000000,
    maxTxPower: 22,
    description: "850 - 950 MHz",
    firmwareFile: "rnode_firmware_heltec32v3.zip",
    chipName: "SX1262"
  },
  0xC8: {
    minFreq: 860000000,
    maxFreq: 930000000,
    maxTxPower: 28,
    description: "850 - 950 MHz",
    firmwareFile: "rnode_firmware_heltec32v4pa.zip",
    chipName: "SX1262"
  },
  0xC6: {
    minFreq: 420000000,
    maxFreq: 520000000,
    maxTxPower: 22,
    description: "420 - 520 MHz",
    firmwareFile: "rnode_firmware_heltec_t114.zip",
    chipName: "SX1268"
  },
  0xC7: {
    minFreq: 850000000,
    maxFreq: 950000000,
    maxTxPower: 22,
    description: "850 - 950 MHz",
    firmwareFile: "rnode_firmware_heltec_t114.zip",
    chipName: "SX1262"
  },
  0xE4: {
    minFreq: 420000000,
    maxFreq: 520000000,
    maxTxPower: 17,
    description: "420 - 520 MHz",
    firmwareFile: "rnode_firmware_tbeam.zip",
    chipName: "SX1278"
  },
  0xE9: {
    minFreq: 850000000,
    maxFreq: 950000000,
    maxTxPower: 17,
    description: "850 - 950 MHz",
    firmwareFile: "rnode_firmware_tbeam.zip",
    chipName: "SX1276"
  },
  0xD4: {
    minFreq: 420000000,
    maxFreq: 520000000,
    maxTxPower: 22,
    description: "420 - 520 MHz",
    firmwareFile: "rnode_firmware_tdeck.zip",
    chipName: "SX1268"
  },
  0xD9: {
    minFreq: 850000000,
    maxFreq: 950000000,
    maxTxPower: 22,
    description: "850 - 950 MHz",
    firmwareFile: "rnode_firmware_tdeck.zip",
    chipName: "SX1262"
  },
  0xDB: {
    minFreq: 420000000,
    maxFreq: 520000000,
    maxTxPower: 22,
    description: "420 - 520 MHz",
    firmwareFile: "rnode_firmware_tbeam_supreme.zip",
    chipName: "SX1268"
  },
  0xDC: {
    minFreq: 850000000,
    maxFreq: 950000000,
    maxTxPower: 22,
    description: "850 - 950 MHz",
    firmwareFile: "rnode_firmware_tbeam_supreme.zip",
    chipName: "SX1262"
  },
  0xE3: {
    minFreq: 420000000,
    maxFreq: 520000000,
    maxTxPower: 22,
    description: "420 - 520 MHz",
    firmwareFile: "rnode_firmware_tbeam_sx1262.zip",
    chipName: "SX1268"
  },
  0xE8: {
    minFreq: 850000000,
    maxFreq: 950000000,
    maxTxPower: 22,
    description: "850 - 950 MHz",
    firmwareFile: "rnode_firmware_tbeam_sx1262.zip",
    chipName: "SX1262"
  },
  0x11: {
    minFreq: 430000000,
    maxFreq: 510000000,
    maxTxPower: 22,
    description: "430 - 510 MHz",
    firmwareFile: "rnode_firmware_rak4631.zip",
    chipName: "SX1262"
  },
  0x12: {
    minFreq: 779000000,
    maxFreq: 928000000,
    maxTxPower: 22,
    description: "779 - 928 MHz",
    firmwareFile: "rnode_firmware_rak4631.zip",
    chipName: "SX1262"
  },
  0x13: {
    minFreq: 430000000,
    maxFreq: 510000000,
    maxTxPower: 22,
    description: "430 - 510 MHz",
    firmwareFile: "rnode_firmware_rak4631_sx1280.zip",
    chipName: "SX1262 + SX1280"
  },
  0x14: {
    minFreq: 779000000,
    maxFreq: 928000000,
    maxTxPower: 22,
    description: "779 - 928 MHz",
    firmwareFile: "rnode_firmware_rak4631_sx1280.zip",
    chipName: "SX1262 + SX1280"
  },
  0x16: {
    minFreq: 779000000,
    maxFreq: 928000000,
    maxTxPower: 22,
    description: "430 - 510 MHz",
    firmwareFile: "rnode_firmware_techo.zip",
    chipName: "SX1262"
  },
  0x17: {
    minFreq: 779000000,
    maxFreq: 928000000,
    maxTxPower: 22,
    description: "779 - 928 MHz",
    firmwareFile: "rnode_firmware_techo.zip",
    chipName: "SX1262"
  },
  0x21: {
    minFreq: 820000000,
    maxFreq: 960000000,
    maxTxPower: 22,
    description: "820 - 960 MHz",
    firmwareFile: "rnode_firmware_opencom_xl.zip",
    chipName: "SX1262 + SX1280"
  },
  0xDE: {
    minFreq: 420000000,
    maxFreq: 520000000,
    maxTxPower: 22,
    description: "420 - 520 MHz",
    firmwareFile: "rnode_firmware_xiao_esp32s3.zip",
    chipName: "SX1262"
  },
  0xDD: {
    minFreq: 850000000,
    maxFreq: 950000000,
    maxTxPower: 22,
    description: "850 - 950 MHz",
    firmwareFile: "rnode_firmware_xiao_esp32s3.zip",
    chipName: "SX1262"
  },
  0xFE: {
    minFreq: 100000000,
    maxFreq: 1100000000,
    maxTxPower: 17,
    description: "(Band capabilities unknown)",
    firmwareFile: null,
    chipName: "Unknown"
  },
  0xFF: {
    minFreq: 100000000,
    maxFreq: 1100000000,
    maxTxPower: 14,
    description: "(Band capabilities unknown)",
    firmwareFile: null,
    chipName: "Unknown"
  },
  // Board ID 0x37 (55 decimal) - based on the test output
  0x37: {
    minFreq: 410000000,
    maxFreq: 525000000,
    maxTxPower: 17,
    description: "410 - 525 MHz",
    firmwareFile: null,
    chipName: "Unknown"
  }
};

/**
 * Get model capabilities for a given board ID
 * 
 * @param modelId - Board/model ID as returned by CMD_BOARD (0x47)
 * @returns Array of [minFrequency, maxFrequency, maxTxPower] or null if model not found
 * 
 * @example
 * const capabilities = getModelCapabilities(0xA4);
 * if (capabilities) {
 *   const [minFreq, maxFreq, maxDbm] = capabilities;
 *   console.log(`Frequency range: ${minFreq} - ${maxFreq} Hz`);
 *   console.log(`Max TX power: ${maxDbm} dBm`);
 * }
 */
export function getModelCapabilities(modelId: number): [number, number, number] | null {
  const model = RNODE_MODELS[modelId];
  if (!model) {
    return null;
  }
  return [model.minFreq, model.maxFreq, model.maxTxPower];
}

/**
 * Get full model information for a given board ID
 * 
 * @param modelId - Board/model ID as returned by CMD_BOARD (0x47)
 * @returns RNodeModel object or null if model not found
 */
export function getModelInfo(modelId: number): RNodeModel | null {
  return RNODE_MODELS[modelId] || null;
}

/**
 * Check if a frequency is valid for a given model
 * 
 * @param modelId - Board/model ID
 * @param frequency - Frequency in Hz
 * @returns true if frequency is within the model's valid range
 */
export function isFrequencyValid(modelId: number, frequency: number): boolean {
  const model = RNODE_MODELS[modelId];
  if (!model) {
    return false;
  }
  return frequency >= model.minFreq && frequency <= model.maxFreq;
}

/**
 * Check if a TX power is valid for a given model
 * 
 * @param modelId - Board/model ID
 * @param txPower - TX power in dBm
 * @returns true if TX power is within the model's valid range
 */
export function isTxPowerValid(modelId: number, txPower: number): boolean {
  const model = RNODE_MODELS[modelId];
  if (!model) {
    return false;
  }
  return txPower >= 0 && txPower <= model.maxTxPower;
}
