import { checkCopy } from "./common.mjs";
import { run, setup } from "./compiler.mjs";
import { randomUUID } from "node:crypto";
checkCopy();
const file = "build/SetupTest-" + randomUUID() + ".exe";
setup(file, true);
run(file, []);
