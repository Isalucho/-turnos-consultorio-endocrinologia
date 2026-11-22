import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  addDays,
  formatDateISO,
  formatDateLong,
  isSameDate,
  minutesToTime,
  parseDateOnly,
  timeToMinutes,
  todayDateOnly,
} from "../src/lib/dates";

describe("fechas", () => {
  it("parseDateOnly y formatDateISO son inversas y usan medianoche UTC", () => {
    const date = parseDateOnly("2026-11-22");
    assert.equal(date.toISOString(), "2026-11-22T00:00:00.000Z");
    assert.equal(formatDateISO(date), "2026-11-22");
  });

  it("formatDateLong da el día de la semana correcto en español", () => {
    assert.equal(formatDateLong(parseDateOnly("2026-11-22")), "Domingo 22 de noviembre de 2026");
    assert.equal(formatDateLong(parseDateOnly("2026-12-01")), "Martes 1 de diciembre de 2026");
  });

  it("addDays cruza fin de mes y de año sin tocar la fecha original", () => {
    const start = parseDateOnly("2026-12-31");
    assert.equal(formatDateISO(addDays(start, 1)), "2027-01-01");
    assert.equal(formatDateISO(addDays(parseDateOnly("2026-11-30"), 1)), "2026-12-01");
    assert.equal(formatDateISO(start), "2026-12-31");
  });

  it("isSameDate compara solo el día", () => {
    assert.equal(isSameDate(parseDateOnly("2026-11-22"), new Date("2026-11-22T00:00:00Z")), true);
    assert.equal(isSameDate(parseDateOnly("2026-11-22"), parseDateOnly("2026-11-23")), false);
  });

  it("todayDateOnly devuelve una medianoche UTC", () => {
    const today = todayDateOnly();
    assert.equal(today.getUTCHours(), 0);
    assert.equal(today.getUTCMinutes(), 0);
  });
});

describe("horas", () => {
  it("timeToMinutes y minutesToTime son inversas", () => {
    assert.equal(timeToMinutes("09:30"), 570);
    assert.equal(minutesToTime(570), "09:30");
    assert.equal(minutesToTime(timeToMinutes("00:05")), "00:05");
    assert.equal(minutesToTime(timeToMinutes("23:59")), "23:59");
  });

  it("minutesToTime vuelve a 00:xx pasada la medianoche", () => {
    assert.equal(minutesToTime(24 * 60 + 30), "00:30");
  });
});
