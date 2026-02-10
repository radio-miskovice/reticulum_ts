import * as path from "node:path";
import * as fs from "node:fs";
import { Identity } from "../Identity";

export const CONFIGDIR = path.resolve(__dirname, "..", "..", "tmp");
export const CONFIGFILE = "test_config";

export function getConfigDir() {
  return path.resolve(CONFIGDIR);
}

export function getConfigOptions() {
  return {
    configdir: getConfigDir(),
    alternateConfig: CONFIGFILE,
  };
}

export function getTestIdentity(): Identity {
  const file = path.resolve(getConfigDir(), "test_identity");
  if (fs.existsSync(file)) {
    return Identity.fromFile(file)!;
  } else {
    const identity = new Identity();
    identity.toFile(file);
    return identity;
  }
}
