"use strict";
/**
 * lib/docxAst.js
 * ─────────────────────────────────────────────────────────────────────────────
 * AST Transformation + Validation pipeline for DOCX → HTML → AST conversion.
 *
 * This is the SINGLE source of structural intelligence in the entire system.
 * It is called by every upload path (Disease, GuidanceStatic) and produces
 * a deterministic, validated AST that is stored in MongoDB and consumed by
 * the shared frontend renderer.
 *
 * Public API:
 *   buildAst(html)  →  DocumentNode  (throws AstValidationError on invalid input)
 *
 * Node Types:
 *   document   { type, children: SectionNode[] }
 *   section    { type, level, children: (HeadingNode | ParagraphNode | ListNode | ImageNode)[] }
 *   heading    { type, level: 1–6, value: string }
 *   paragraph  { type, value: string }
 *   list       { type, ordered: bool, items: string[] }
 *   image      { type, src: string, alt: string }
 * ─────────────────────────────────────────────────────────────────────────────
 */

const cheerio = require("cheerio");

// ── Allowed node type enum ────────────────────────────────────────────────────
const VALID_TYPES = new Set(["document", "section", "heading", "paragraph", "list", "image"]);

// ── Heuristic heading pattern: "1. ", "A. ", "i. ", "(1) " at line start ─────
const NUMBERED_HEADING_RE = /^(?:\(?\d+\)?|[A-Z]|[ivxlcdm]+)[\.\)]\s+/i;

// ── AstValidationError ────────────────────────────────────────────────────────
class AstValidationError extends Error {
  constructor(message, node) {
    super(message);
    this.name   = "AstValidationError";
    this.node   = node;
  }
}

// ── Validator ─────────────────────────────────────────────────────────────────
function validateNode(node, path = "root") {
  if (!node || typeof node !== "object") {
    throw new AstValidationError(`Node at "${path}" is not an object`, node);
  }

  if (!node.type) {
    throw new AstValidationError(`Node at "${path}" is missing required field "type"`, node);
  }

  if (!VALID_TYPES.has(node.type)) {
    throw new AstValidationError(
      `Node at "${path}" has unknown type "${node.type}". Allowed: ${[...VALID_TYPES].join(", ")}`,
      node
    );
  }

  switch (node.type) {
    case "heading":
      if (typeof node.level !== "number" || node.level < 1 || node.level > 6) {
        throw new AstValidationError(
          `HeadingNode at "${path}" must have level 1–6, got: ${node.level}`, node
        );
      }
      if (typeof node.value !== "string" || node.value.trim() === "") {
        throw new AstValidationError(
          `HeadingNode at "${path}" must have a non-empty "value"`, node
        );
      }
      break;

    case "paragraph":
      if (typeof node.value !== "string") {
        throw new AstValidationError(
          `ParagraphNode at "${path}" must have a string "value"`, node
        );
      }
      break;

    case "list":
      if (typeof node.ordered !== "boolean") {
        throw new AstValidationError(
          `ListNode at "${path}" must have a boolean "ordered" field`, node
        );
      }
      if (!Array.isArray(node.items) || node.items.length === 0) {
        throw new AstValidationError(
          `ListNode at "${path}" must have a non-empty "items" array`, node
        );
      }
      break;

    case "image":
      if (typeof node.src !== "string" || node.src.trim() === "") {
        throw new AstValidationError(
          `ImageNode at "${path}" must have a non-empty "src"`, node
        );
      }
      break;

    case "section":
      if (!Array.isArray(node.children)) {
        throw new AstValidationError(
          `SectionNode at "${path}" must have a "children" array`, node
        );
      }
      node.children.forEach((child, i) => validateNode(child, `${path}.children[${i}]`));
      break;

    case "document":
      if (!Array.isArray(node.children)) {
        throw new AstValidationError(
          `DocumentNode at "${path}" must have a "children" array`, node
        );
      }
      node.children.forEach((child, i) => validateNode(child, `${path}.children[${i}]`));
      break;
  }
}

// ── Heading tag → level map ───────────────────────────────────────────────────
const HEADING_LEVEL = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };

// ── Core transformer ──────────────────────────────────────────────────────────
/**
 * buildAst(html)
 *
 * Converts mammoth-generated HTML into a validated DocumentNode AST.
 * Throws AstValidationError if the resulting tree violates schema rules.
 *
 * @param  {string} html  - Raw HTML string from mammoth.convertToHtml()
 * @returns {object}       - DocumentNode
 */
function buildAst(html) {
  if (!html || typeof html !== "string") {
    return { type: "document", children: [] };
  }

  const $ = cheerio.load(html, { decodeEntities: false });

  // ── Phase 1: Walk top-level elements → flat raw node stream ──────────────
  const rawNodes = [];

  $("body").children().each(function () {
    const el   = $(this);
    const tag  = this.tagName ? this.tagName.toLowerCase() : "";
    const text = el.text().trim();

    // — Heading elements (native DOCX styles, highest priority) ——
    if (HEADING_LEVEL[tag]) {
      if (text) {
        rawNodes.push({ type: "heading", level: HEADING_LEVEL[tag], value: text });
      }
      return;
    }

    // — List elements ——
    if (tag === "ul" || tag === "ol") {
      const items = [];
      el.find("li").each(function () {
        const li = $(this).text().trim();
        if (li) items.push(li);
      });
      if (items.length) {
        rawNodes.push({ type: "list", ordered: tag === "ol", items });
      }
      return;
    }

    // — Image elements ——
    if (tag === "img") {
      const src = el.attr("src") || "";
      if (src) {
        rawNodes.push({ type: "image", src, alt: el.attr("alt") || "" });
      }
      return;
    }

    // — Paragraph with embedded image ——
    const embeddedImg = el.find("img");
    if (embeddedImg.length) {
      embeddedImg.each(function () {
        const src = $(this).attr("src") || "";
        if (src) rawNodes.push({ type: "image", src, alt: $(this).attr("alt") || "" });
      });
      // Also extract the paragraph text if any
      const pText = el.clone().find("img").remove().end().text().trim();
      if (pText) rawNodes.push(...splitParagraph(pText));
      return;
    }

    // — Paragraph elements ——
    if ((tag === "p" || tag === "div") && text) {
      rawNodes.push(...splitParagraph(text));
      return;
    }

    // — Table: flatten each row into a paragraph ——
    if (tag === "table") {
      el.find("tr").each(function () {
        const rowText = $(this).find("td, th").map(function () {
          return $(this).text().trim();
        }).get().filter(Boolean).join("  |  ");
        if (rowText) rawNodes.push({ type: "paragraph", value: rowText });
      });
      return;
    }
  });

  // ── Phase 2: Group raw nodes into SectionNode tree ────────────────────────
  const sections  = [];
  let currentSection = null;

  for (const node of rawNodes) {
    if (node.type === "heading") {
      // Every heading starts a new section
      currentSection = {
        type:     "section",
        level:    node.level,
        children: [node],   // heading is first child of its own section
      };
      sections.push(currentSection);
    } else {
      // Paragraph, list, or image → append to current section
      if (!currentSection) {
        // Content before any heading → create an implicit section
        currentSection = { type: "section", level: 0, children: [] };
        sections.push(currentSection);
      }
      currentSection.children.push(node);
    }
  }

  // ── Phase 3: Build DocumentNode ───────────────────────────────────────────
  const documentNode = { type: "document", children: sections };

  // ── Phase 4: Validate ─────────────────────────────────────────────────────
  validateNode(documentNode);

  return documentNode;
}

/**
 * splitParagraph(text)
 *
 * Detects merged text like "1. Definition Severe Combined Immunodeficiency..."
 * Splits it into a HeadingNode + ParagraphNode if a numbered/lettered prefix
 * is detected. Otherwise returns a single ParagraphNode.
 *
 * @param  {string} text
 * @returns {object[]}  Array of 1 or 2 AST nodes
 */
function splitParagraph(text) {
  const match = text.match(NUMBERED_HEADING_RE);
  if (match) {
    const headingText = text.slice(0, match[0].length).trim().replace(/[\.\)]\s*$/, "").trim();
    const bodyText    = text.slice(match[0].length).trim();

    // Only split if there is meaningful body text after the prefix
    if (bodyText.length > 0) {
      const nodes = [{ type: "heading", level: 2, value: headingText }];
      if (bodyText) nodes.push({ type: "paragraph", value: bodyText });
      return nodes;
    }
  }

  return [{ type: "paragraph", value: text }];
}

// ── Exports ───────────────────────────────────────────────────────────────────
module.exports = { buildAst, AstValidationError };
