import { DatabaseSync as Native } from "node:sqlite";
import { dedicatedDatabase } from "../src/qualification/journal.ts";

// 앱 연결을 빌리지 않는다. 시험이 직접 새로 연 연결만 원장에 주입한다.
export const DatabaseSync = dedicatedDatabase(Native);
export type DatabaseSync = Native;
