"use strict";

const { asAuthoredGeometry } = require("./geojson-geometry");

const CAMPUSES = ["hssc", "nsc"];

function asI18n(value, where, errors) {
  if (typeof value === "string") {
    if (value.trim() === "") {
      errors.push(`${where} must not be blank`);
      return null;
    }
    return { ko: value, en: value };
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    errors.push(`${where} must be a string or an object with ko/en`);
    return null;
  }
  if (typeof value.ko !== "string" || value.ko.trim() === "") {
    errors.push(`${where}.ko must be a non-empty string`);
    return null;
  }
  return {
    ko: value.ko,
    en: typeof value.en === "string" && value.en.trim() !== "" ? value.en : value.ko,
  };
}

function asShape(raw, i, errors) {
  const own = [];
  const where = `shapes[${i}]`;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    errors.push(`${where} must be an object`);
    return null;
  }
  if (typeof raw.id !== "string" || raw.id.trim() === "") {
    errors.push(`${where}.id must be a non-empty string`);
    return null;
  }
  const where2 = `shapes[${i}] ("${raw.id}")`;

  if (!CAMPUSES.includes(raw.campus)) {
    own.push(`${where2}.campus must be one of [${CAMPUSES.join(", ")}]`);
  }
  if (typeof raw.layerId !== "string" || raw.layerId.trim() === "") {
    own.push(`${where2}.layerId must be a non-empty string`);
  }
  if (typeof raw.order !== "number" || !Number.isFinite(raw.order)) {
    own.push(`${where2}.order must be a finite number`);
  }
  if (raw.skkuId !== null && (typeof raw.skkuId !== "number" || !Number.isInteger(raw.skkuId))) {
    own.push(`${where2}.skkuId must be an integer, or null for geometry with no building`);
  } else if (raw.skkuId !== null && !(Number.isSafeInteger(raw.skkuId) && raw.skkuId >= 1)) {
    own.push(`${where2}.skkuId must be a positive safe integer, the building id campusMap.do assigns`);
  }

  const geometry = asAuthoredGeometry(raw.geometry, `${where2}.geometry`, own);
  const title = asI18n(raw.title, `${where2}.title`, own);
  const subtitle =
    raw.subtitle === undefined || raw.subtitle === null
      ? null
      : asI18n(raw.subtitle, `${where2}.subtitle`, own);

  errors.push(...own);
  if (own.length > 0 || !geometry || !title) return null;

  return {
    _id: raw.id,
    campus: raw.campus,
    layerId: raw.layerId,
    geometry,
    title,
    subtitle,
    skkuId: raw.skkuId,
    order: raw.order,
    updatedAt: new Date(),
  };
}

function parseCampusShapesFile(text) {
  const errors = [];
  let root;
  try {
    root = JSON.parse(text);
  } catch (err) {
    return { docs: [], errors: [`file is not valid JSON: ${err.message}`] };
  }
  if (typeof root !== "object" || root === null || Array.isArray(root)) {
    return { docs: [], errors: ["file must be a JSON object"] };
  }
  if (!Array.isArray(root.shapes)) {
    return { docs: [], errors: ["shapes must be an array"] };
  }

  const docs = [];
  const seen = new Set();
  root.shapes.forEach((raw, i) => {
    const doc = asShape(raw, i, errors);
    if (!doc) return;
    if (seen.has(doc._id)) {
      errors.push(`shapes[${i}] ("${doc._id}") duplicates an earlier id`);
      return;
    }
    seen.add(doc._id);
    docs.push(doc);
  });

  return { docs, errors };
}

module.exports = { parseCampusShapesFile };
