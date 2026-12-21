// Shatayushi Generic Medico — public medicine catalogue search.
// Public prices are intentionally never displayed.
// Search data is loaded from catalogue.csv; WhatsApp confirms current stock and price.
"use strict";

const WA_NUMBER = "917715897277";
const PAGE_SIZE = 100;
const $ = (id) => document.getElementById(id);
let allProducts = [];
let groupsToShow = [];
let visibleGroupCount = PAGE_SIZE;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[ch]);
}

function parseCsv(text) {
  const rows = [];
  let row = [], value = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' && quoted && text[i + 1] === '"') {
      value += '"'; i++;
    } else if (ch === '"') {
      quoted = !quoted;
    } else if (ch === "," && !quoted) {
      row.push(value); value = "";
    } else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(value);
      if (row.some((cell) => cell !== "")) rows.push(row);
      row = []; value = "";
    } else {
      value += ch;
    }
  }
  row.push(value);
  if (row.some((cell) => cell !== "")) rows.push(row);
  const headers = (rows.shift() || []).map((header) => String(header).replace(/^\uFEFF/, ""));
  return rows.map((cells) => Object.fromEntries(headers.map((key, index) => [key, cells[index] ?? ""])));
}

function normaliseName(value) {
  return String(value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

function normaliseComposition(value) {
  return String(value ?? "").normalize("NFKD").toUpperCase()
    .replace(/MICROGRAMS?/g, "MCG")
    .replace(/MILLIGRAMS?/g, "MG")
    .replace(/GRAMS?/g, "G")
    .replace(/\s+/g, "")
    .replace(/[()]/g, "")
    .replace(/[^A-Z0-9+.%/]/g, "");
}

function canonicalComposition(value) {
  return normaliseComposition(value)
    .replace(/SITAGLIPTINE/g, "SITAGLIPTIN")
    // Treat common salt/name variants as search aliases only.
    .replace(/METFORMINHYDROCHLORIDE|METFORMINHCL/g, "METFORMIN");
}

// Search aliases are used only to recognise ingredient names, never to declare
// two products interchangeable. Strength, full combination and dosage form
// remain part of product grouping and pharmacist confirmation.
const INGREDIENT_ALIASES = new Map([
  ["ACETAMINOPHEN", "PARACETAMOL"],
  ["PARACETAMOL", "PARACETAMOL"],
  ["METFORMINHYDROCHLORIDE", "METFORMIN"],
  ["METFORMINHCL", "METFORMIN"],
  ["METFORMIN", "METFORMIN"],
  ["SITAGLIPTINE", "SITAGLIPTIN"],
  ["SITAGLIPTIN", "SITAGLIPTIN"],
  ["TORASEMIDE", "TORSEMIDE"],
  ["TORSEMIDE", "TORSEMIDE"],
  ["CHOLECALCIFEROL", "VITAMIND3"],
  ["VITAMIND3", "VITAMIND3"],
  ["PYRIDOXINEHCL", "PYRIDOXINE"],
  ["PYRIDOXINE", "PYRIDOXINE"],
  ["AMOXYCILLIN", "AMOXICILLIN"],
  ["AMOXICILLIN", "AMOXICILLIN"]
]);

function canonicalIngredient(value) {
  const key = normaliseComposition(value)
    .replace(/METFORMIN(?:HYDROCHLORIDE|HCL)/g, "METFORMIN")
    .replace(/SITAGLIPTINE/g, "SITAGLIPTIN")
    .replace(/TORASEMIDE/g, "TORSEMIDE")
    // Collapse paired generic/synonym labels so "Cholecalciferol (Vitamin D3)"
    // is indexed as one ingredient rather than two concatenated names.
    // Treat Vitamin D3, abbreviated Vit D3, and Cholecalciferol as
    // the same ingredient, including catalogue labels that list both names.
    .replace(/CHOLECALCIFEROL/g, "VITAMIND3")
    .replace(/VITD3/g, "VITAMIND3")
    .replace(/(?:VITAMIND3){2,}/g, "VITAMIND3")
    .replace(/PYRIDOXINEHCL/g, "PYRIDOXINE")
    .replace(/AMOXYCILLIN/g, "AMOXICILLIN")
    .replace(/ATORVASTATINCALCIUM/g, "ATORVASTATIN");
  return INGREDIENT_ALIASES.get(key) || key;
}

function ingredientComponentMatches(query) {
  const queryKey = canonicalIngredient(query);
  if (!queryKey || queryKey.includes("+")) return [];
  const hasStrength = /[0-9]+(?:MCG|MG|IU|G|ML|%|MEQ|MMOL)/.test(queryKey);
  return allProducts.filter((p) => {
    const components = String(p.composition || "").split("+");
    return components.some((part) => {
      const componentKey = canonicalIngredient(part);
      if (hasStrength) return componentKey === queryKey;
      if (componentKey === queryKey) return true;
      // A bare ingredient query matches that exact ingredient followed by
      // a numeric strength (e.g. ATORVASTATIN10MG), not a partial word.
      const remainder = componentKey.slice(queryKey.length);
      return componentKey.startsWith(queryKey) && /^[0-9]/.test(remainder);
    });
  });
}

function identifyForm(name, pack) {
  const n = " " + normaliseName(name) + " ";
  const p = " " + normaliseName(pack) + " ";
  const tests = [
    ["eye drops", /\bEYE\s+DROPS?\b/],
    ["ear drops", /\bEAR\s+DROPS?\b/],
    ["nasal drops", /\bNASAL\s+DROPS?\b/],
    ["vaginal tablet", /\bVAGINAL\s+TABLETS?\b/],
    ["suspension", /\bSUSP(?:ENSION)?\b/],
    ["syrup", /\bSYP\b|\bSYRUP\b/],
    ["tablet", /\bTAB(?:S|LET|LETS)?\b|\bTABLETS?\b/],
    ["capsule", /\bCAPS?\b|\bCAPSULES?\b/],
    ["cream", /\bCREAM\b/],
    ["ointment", /\bOINT\b|\bOINTMENT\b/],
    ["gel", /\bGEL\b/],
    ["lotion", /\bLOTION\b/],
    ["liquid", /\bLIQUID\b/],
    ["solution", /\bSOLUTION\b/],
    ["drops", /\bDROPS?\b/],
    ["injection", /\bINJ\b|\bINJECTION\b/],
    ["powder", /\bPOWDER\b/],
    ["soap", /\bSOAP\b/],
    ["spray", /\bSPRAY\b/],
    ["inhaler", /\bINHALER\b/],
    ["respule", /\bRESPULES?\b/],
    ["sachet", /\bSACHETS?\b/],
    ["gargle", /\bGARGLE\b/],
    ["mouthwash", /\bMOUTHWASH\b/],
    ["patch", /\bPATCH\b/],
    ["suppository", /\bSUPPOSITORY\b/]
  ];
  let forms = tests.filter(([, re]) => re.test(n)).map(([form]) => form);
  if (forms.some((f) => ["eye drops", "ear drops", "nasal drops"].includes(f))) {
    forms = forms.filter((f) => f !== "drops");
  }
  if (forms.includes("vaginal tablet")) forms = forms.filter((f) => f !== "tablet");
  const packForms = [];
  if (/\bTAB(?:S|LET|LETS)?\b|\bTABLETS?\b/.test(p)) packForms.push("tablet");
  if (/\bCAPS?\b|\bCAPSULES?\b/.test(p)) packForms.push("capsule");

  let form = "";
  if (forms.length === 1) form = forms[0];
  else if (forms.length > 1) return "";
  if (form && packForms.length === 1 && form !== packForms[0]) return "";
  if (form && packForms.length > 1) return "";
  if (!form && packForms.length === 1) form = packForms[0];
  if (!form) return "";

  const releaseTokens = ["SR", "ER", "CR", "XR", "XL", "MR", "PR", "EC", "DT", "ODT"];
  const releases = releaseTokens.filter((token) => new RegExp("\\b" + token + "\\b").test(n));
  return form + (releases.length ? ":" + releases.join("+") : "");
}

function toProduct(raw, index) {
  const medicineName = String(raw.medicine_name ?? "").trim();
  const composition = String(raw.composition ?? "").trim();
  const packSize = String(raw.pack_size ?? "").trim();
  return {
    id: "stock-" + (index + 1),
    medicine_name: medicineName,
    composition: composition,
    pack_size: packSize,
    nameKey: normaliseName(medicineName),
    compositionKey: normaliseComposition(composition),
    formKey: identifyForm(medicineName, packSize)
  };
}

function prepareProducts(rows) {
  const products = rows.map(toProduct).filter((p) => p.medicine_name && p.composition);
  const byGroup = new Map();
  products.forEach((product) => {
    // Group only when recorded composition/strength AND identifiable form match.
    // Unclear dosage forms remain separate; this avoids guessing substitutions.
    const key = product.compositionKey && product.formKey
      ? product.compositionKey + "|||" + product.formKey
      : "single|||" + product.id;
    product.groupKey = key;
    if (!byGroup.has(key)) byGroup.set(key, []);
    byGroup.get(key).push(product);
  });
  return { products: products, byGroup: byGroup };
}

let productGroups = new Map();

function searchGroups(query) {
  const nameQuery = normaliseName(query);
  const compQuery = normaliseComposition(query);
  if (nameQuery.length < 2) return { groups: [], mode: "none", hits: 0 };

  // Match brand names plus exact ingredient components within combinations.
  let hits = allProducts.filter((p) => p.nameKey.includes(nameQuery));
  const exactCompositionQuery = canonicalComposition(query);
  const hasStrength = /[0-9]+(?:MCG|MG|IU|G|ML|%|MEQ|MMOL)/.test(exactCompositionQuery);
  const compositionHits = compQuery.length >= 2
    ? allProducts.filter((p) => {
        const productComposition = canonicalComposition(p.composition);
        const exactCompositionMatch = productComposition === exactCompositionQuery;
        const ingredientMatch = String(p.composition || "").split("+").some((part) => {
          const componentKey = canonicalIngredient(part);
          if (hasStrength) return componentKey === canonicalIngredient(query);
          if (componentKey === canonicalIngredient(query)) return true;
          const remainder = componentKey.slice(canonicalIngredient(query).length);
          return componentKey.startsWith(canonicalIngredient(query)) && /^[0-9]/.test(remainder);
        });

        // Preserve the existing Metformin 1000 mg SR/ER lookup behaviour.
        const metforminStrengthQuery = /^METFORMIN1000MG$/.test(exactCompositionQuery);
        const metforminStrengthProduct = productComposition.startsWith("METFORMIN") &&
          !productComposition.includes("+") && productComposition.includes("1000MG");

        // Full multi-ingredient composition searches are supported as phrases.
        const fullCompositionPhraseMatch = /\s/.test(String(query).trim()) &&
          !/[0-9]/.test(String(query)) &&
          productComposition.includes(exactCompositionQuery) &&
          exactCompositionQuery.includes("+");

        return exactCompositionMatch || ingredientMatch ||
          (metforminStrengthQuery && metforminStrengthProduct) ||
          fullCompositionPhraseMatch;
      })
    : [];

  // Also support flexible word-by-word searches across medicine name and
  // composition. This allows "Hydrochloride", "Metformin 500", and
  // "Metformin Hydrochloride 500 mg" to find the same relevant entries.
  const splitSearchTokens = (value) => {
    let tokens = normaliseName(value)
      .replace(/([A-Z])([0-9])/g, "$1 $2")
      .replace(/([0-9])([A-Z])/g, "$1 $2")
      .split(/\s+/).filter(Boolean);

    // Units such as MG/MCG are optional in a customer's search.
    tokens = tokens.filter((token) => !["MG", "MCG", "G", "IU"].includes(token));

    // Metformin HCl and Metformin Hydrochloride are catalogue naming variants.
    // Treat the salt wording as an optional addition only when Metformin is
    // also present; a standalone "Hydrochloride" search remains unchanged.
    if (tokens.includes("METFORMIN")) {
      tokens = tokens.filter((token) => !["HCL", "HYDROCHLORIDE"].includes(token));
    }
    return tokens;
  };
  const queryTokens = splitSearchTokens(query);
  const tokenHits = queryTokens.length
    ? allProducts.filter((p) => {
        const nameTokens = new Set(splitSearchTokens(p.medicine_name || ""));
        const nameMatch = queryTokens.every((token) => nameTokens.has(token));

        // Search each composition ingredient separately. All words typed by
        // the customer must match one ingredient, but the catalogue ingredient
        // may contain additional words (e.g. METFORMIN HYDROCHLORIDE 500 MG).
        const compositionMatch = String(p.composition || "").split("+").some((part) => {
          const componentTokens = new Set(splitSearchTokens(part));
          return queryTokens.every((token) => componentTokens.has(token));
        });
        return nameMatch || compositionMatch;
      })
    : [];

  // A single-word search should also find that word anywhere in composition.
  // Multi-word searches use tokenHits above to keep all terms together.
  const compositionWordHits = queryTokens.length === 1
    ? allProducts.filter((p) => normaliseName(p.composition).includes(nameQuery))
    : [];

  const seenHitIds = new Set(hits.map((p) => p.id));
  [...compositionHits, ...tokenHits, ...compositionWordHits].forEach((p) => {
    if (!seenHitIds.has(p.id)) {
      hits.push(p);
      seenHitIds.add(p.id);
    }
  });
  const mode = allProducts.some((p) => p.nameKey.includes(nameQuery)) ? "name" : "composition";
  if (!hits.length) return { groups: [], mode: mode, hits: 0 };

  const keys = [...new Set(hits.map((p) => p.groupKey))];
  const groups = keys.map((key) => {
    const matches = hits.filter((p) => p.groupKey === key);
    const members = productGroups.get(key) || matches;
    return {
      key: key,
      mode: mode,
      matchedNames: [...new Set(matches.map((p) => p.medicine_name))],
      composition: members[0]?.composition || matches[0]?.composition || "",
      formKey: members[0]?.formKey || "",
      products: members
    };
  });
  groups.sort((a, b) => {
    const exactA = a.matchedNames.some((n) => normaliseName(n) === nameQuery) ? 0 : 1;
    const exactB = b.matchedNames.some((n) => normaliseName(n) === nameQuery) ? 0 : 1;
    return exactA - exactB || a.matchedNames[0].localeCompare(b.matchedNames[0]);
  });
  return { groups: groups, mode: mode, hits: hits.length };
}

function whatsappUrl(product, searchedTerm) {
  const message = [
    "Hello Shatayushi Generic Medico,",
    "I would like to enquire about: " + product.medicine_name,
    "Composition: " + product.composition,
    "Pack size: " + product.pack_size,
    searchedTerm ? "I searched for: " + searchedTerm : "",
    "Please confirm current availability and price. Thank you."
  ].filter(Boolean).join("\n");
  return "https://wa.me/" + WA_NUMBER + "?text=" + encodeURIComponent(message);
}

function renderGroup(group, searchedTerm) {
  const names = group.matchedNames.slice(0, 3).join(", ") +
    (group.matchedNames.length > 3 ? " and more" : "");
  const title = group.mode === "name" ? "Search match: " + names : "Composition search results";
  const note = group.products.length > 1
    ? "Other catalogue entries below share the same recorded composition, strength and identifiable dosage form. Ask the pharmacist to confirm suitability before changing a prescribed medicine."
    : (!group.formKey
      ? "The dosage form could not be identified reliably from the supplied name and pack details. This entry has not been grouped with other products."
      : "This product is listed in the catalogue. Ask the pharmacist to confirm suitability and current availability.");

  const productRows = group.products.map((p) => {
    const pack = p.pack_size ? "Pack size: " + escapeHtml(p.pack_size) : "Pack size: please enquire";
    return '<div class="product-row">' +
      '<div class="medicine-thumb" role="img" aria-label="Illustrative medicine symbol, not the actual product pack">' +
      '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect x="15" y="8" width="34" height="48" rx="6" fill="#ffffff" stroke="#176b3c" stroke-width="2"/><rect x="15" y="17" width="34" height="9" fill="#dcefe3"/><path d="M23 36h18M23 42h13" stroke="#176b3c" stroke-width="2.5" stroke-linecap="round"/><path d="M32 28v5m-2.5-2.5h5" stroke="#21834b" stroke-width="2" stroke-linecap="round"/></svg>' +
      '<span>Medicine</span></div>' +
      '<div class="product-info"><div class="product-name">' + escapeHtml(p.medicine_name) + '</div>' +
      '<div class="product-pack">' + pack + '</div></div>' +
      '<a class="btn" href="' + escapeHtml(whatsappUrl(p, searchedTerm)) + '" target="_blank" rel="noopener">Enquire on WhatsApp</a>' +
      '</div>';
  }).join("");

  return '<article class="group-card">' +
    '<span class="result-label">' + (group.mode === "name" ? "Medicine name found" : "Composition match") + '</span>' +
    '<h3>' + escapeHtml(title) + '</h3>' +
    '<div class="composition-line"><div class="composition-thumb" role="img" aria-label="Illustrative composition symbol, not an actual medicine photograph"><svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect x="15" y="8" width="34" height="48" rx="6" fill="#ffffff" stroke="#176b3c" stroke-width="2"/><rect x="15" y="17" width="34" height="9" fill="#dcefe3"/><path d="M23 36h18M23 42h13" stroke="#176b3c" stroke-width="2.5" stroke-linecap="round"/><path d="M32 28v5m-2.5-2.5h5" stroke="#21834b" stroke-width="2" stroke-linecap="round"/></svg></div><div class="composition"><b>Composition:</b> ' + escapeHtml(group.composition) + '</div></div>' +
    '<div class="group-note">' + escapeHtml(note) + '</div>' +
    productRows +
    '</article>';
}

function renderVisible(query) {
  const shown = groupsToShow.slice(0, visibleGroupCount);
  $("results").innerHTML = shown.map((group) => renderGroup(group, query)).join("");
  if (visibleGroupCount < groupsToShow.length) {
    $("more").innerHTML = '<button class="btn light" id="load-more" type="button">Show more results</button>';
    $("load-more").addEventListener("click", () => {
      visibleGroupCount += PAGE_SIZE;
      renderVisible(query);
    });
  } else {
    $("more").innerHTML = "";
  }
}

function renderResults(query) {
  const result = searchGroups(query);
  groupsToShow = result.groups;
  visibleGroupCount = PAGE_SIZE;
  $("more").innerHTML = "";

  if (!query.trim()) {
    $("count").textContent = allProducts.length.toLocaleString("en-IN") + " products in catalogue";
    $("results").innerHTML = '<div class="empty"><h3>Search by medicine name</h3>Enter a name from the catalogue, or search by composition.</div>';
    return;
  }
  if (query.trim().length < 2) {
    $("count").textContent = "Enter at least 2 characters to search.";
    $("results").innerHTML = '<div class="empty">Please type at least 2 letters or numbers.</div>';
    return;
  }
  if (!result.groups.length) {
    $("count").textContent = "No catalogue match found.";
    const message = "Hello Shatayushi Generic Medico, please help me check this medicine: " + query;
    const url = "https://wa.me/" + WA_NUMBER + "?text=" + encodeURIComponent(message);
    $("results").innerHTML = '<div class="empty"><h3>We could not find this medicine in the current catalogue.</h3>' +
      'Please check the spelling or send the medicine name to our pharmacist on WhatsApp.' +
      '<p style="margin:14px 0 0"><a class="btn" href="' + escapeHtml(url) + '" target="_blank" rel="noopener">Ask pharmacist on WhatsApp</a></p></div>';
    return;
  }
  const countLabel = result.mode === "name"
    ? result.hits + " medicine-name match" + (result.hits === 1 ? "" : "es") + " found"
    : result.hits + " composition result" + (result.hits === 1 ? "" : "s") + " found";
  $("count").textContent = countLabel + ". Related entries are grouped only on exact composition/strength and identifiable form.";
  renderVisible(query);
}

function loadCatalogue() {
  try {
    const csvText = window.SHATAYUSHI_CATALOGUE_CSV;
    if (typeof csvText !== "string" || !csvText.length) throw new Error("Embedded catalogue data is missing.");
    const rows = parseCsv(csvText);
    const prepared = prepareProducts(rows);
    if (!prepared.products.length) throw new Error("No medicine records were found.");
    allProducts = prepared.products;
    productGroups = prepared.byGroup;
    $("count").textContent = allProducts.length.toLocaleString("en-IN") + " products in catalogue";
    renderResults("");
  } catch (error) {
    $("count").textContent = "Catalogue could not be loaded.";
    $("results").innerHTML = '<div class="empty"><h3>We could not load the medicine catalogue.</h3>Please contact Shatayushi Generic Medico on WhatsApp. <p class="status">' + escapeHtml(error.message) + '</p></div>';
    console.error(error);
  }
}
$("search-btn").addEventListener("click", () => renderResults($("search").value));
$("search").addEventListener("keydown", (event) => {
  if (event.key === "Enter") renderResults($("search").value);
});
$("clear-btn").addEventListener("click", () => {
  $("search").value = "";
  renderResults("");
  $("search").focus();
});


const prescriptionInput = $("prescription-file");
const prescriptionButton = $("prescription-upload-btn");
const prescriptionStatus = $("prescription-status");

prescriptionButton.addEventListener("click", () => prescriptionInput.click());

const prescriptionShareButton = $("prescription-share-btn");
let selectedPrescriptionFile = null;

prescriptionInput.addEventListener("change", () => {
  selectedPrescriptionFile = prescriptionInput.files && prescriptionInput.files[0] || null;
  if (!selectedPrescriptionFile) {
    prescriptionShareButton.classList.add("hidden");
    prescriptionStatus.textContent = "";
    return;
  }
  if (selectedPrescriptionFile.size > 15 * 1024 * 1024) {
    prescriptionStatus.textContent = "Please choose a photo or PDF smaller than 15 MB.";
    prescriptionInput.value = "";
    selectedPrescriptionFile = null;
    prescriptionShareButton.classList.add("hidden");
    return;
  }
  prescriptionShareButton.classList.remove("hidden");
  prescriptionStatus.textContent = "Prescription selected: " + selectedPrescriptionFile.name + ". Now tap Share prescription.";
});

prescriptionShareButton.addEventListener("click", () => {
  if (!selectedPrescriptionFile) {
    prescriptionStatus.textContent = "Please choose a prescription photo or PDF first.";
    return;
  }

  const message = "Hello Shatayushi Generic Medico, I would like to place an order. I will attach my prescription here.";
  const whatsappChat = "https://wa.me/" + WA_NUMBER + "?text=" + encodeURIComponent(message);
  prescriptionStatus.textContent = "WhatsApp is opening. In the chat, tap the attachment icon and select your prescription photo or PDF to send.";
  window.open(whatsappChat, "_blank", "noopener");
});

loadCatalogue();
