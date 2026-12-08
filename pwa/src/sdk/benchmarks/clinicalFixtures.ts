/**
 * Strictly Synthetic, Zero-PHI Clinical, Pharmacy & Accessibility Benchmark Fixtures.
 *
 * Used by `clinicalEvaluation.test.ts` so hospitals, clinics, NGOs, and
 * open-source contributors can deterministically benchmark extractor accuracy,
 * low-confidence safety triggers, and malformed-input resilience.
 */

export interface ClinicalExtractorFixture {
  id: string;
  category: "prescription" | "clinical_lab" | "receipt" | "malformed";
  expectedKind: "medication" | "clinical_lab" | "receipt" | "none";
  ocrConfidence?: number;
  expectLowConfidenceWarning?: boolean;
  expectSafetyBanner?: boolean;
  expectMedicationStrength?: boolean;
  expectRxNumber?: boolean;
  expectExpiryDate?: boolean;
  expectOutOfRangeCountMin?: number;
  expectFollowUpDate?: boolean;
  expectReceiptTotal?: boolean;
  text: string;
}

export interface DischargeSummaryFixture {
  id: string;
  text: string;
  expectedMinWarnings: number;
  expectedMinMedications: number;
  expectedMinFollowUps: number;
}

export const CLINICAL_EXTRACTOR_FIXTURES: ClinicalExtractorFixture[] = [
  // 6 Synthetic Prescription Labels
  {
    id: "rx-standard-lisinopril",
    category: "prescription",
    expectedKind: "medication",
    ocrConfidence: 94,
    expectSafetyBanner: true,
    expectMedicationStrength: true,
    expectRxNumber: true,
    expectExpiryDate: true,
    text: [
      "COMMUNITY CARE PHARMACY",
      "LISINOPRIL 10mg TABLET",
      "Rx# RX482910",
      "Take 1 tablet by mouth once daily for blood pressure.",
      "Refills: 2 remaining",
      "Discard after: 12/2027",
      "Warning: May cause dizziness when standing quickly.",
    ].join("\n"),
  },
  {
    id: "rx-low-confidence-metformin",
    category: "prescription",
    expectedKind: "medication",
    ocrConfidence: 62,
    expectLowConfidenceWarning: true,
    expectSafetyBanner: true,
    expectMedicationStrength: true,
    expectRxNumber: true,
    text: [
      "METFORMIN HCL 500mg",
      "Rx Number: RX-773019",
      "Take 1 tablet by mouth twice daily with meals",
      "Warning: Avoid excessive alcohol intake.",
    ].join("\n"),
  },
  {
    id: "rx-expiry-amoxicillin",
    category: "prescription",
    expectedKind: "medication",
    ocrConfidence: 88,
    expectSafetyBanner: true,
    expectMedicationStrength: true,
    expectRxNumber: true,
    expectExpiryDate: true,
    text: [
      "PEDIATRIC CARE PHARMACY",
      "AMOXICILLIN 250mg/5mL SUSPENSION",
      "Prescription #AMX99214",
      "Take 5 mL by mouth every 8 hours for 10 days",
      "Expiry: 2026-12-22",
      "Important: Shake bottle well and refrigerate between doses.",
    ].join("\n"),
  },
  {
    id: "rx-pediatric-cetirizine",
    category: "prescription",
    expectedKind: "medication",
    ocrConfidence: 91,
    expectSafetyBanner: true,
    expectMedicationStrength: true,
    expectRxNumber: true,
    text: [
      "CETIRIZINE 5mg CHEWABLE",
      "Rx: CET55012",
      "Chew 1 tablet once daily at bedtime",
      "Refills: 0",
      "Keep out of reach of children.",
    ].join("\n"),
  },
  {
    id: "rx-anticoagulant-warfarin",
    category: "prescription",
    expectedKind: "medication",
    ocrConfidence: 74,
    expectLowConfidenceWarning: true,
    expectSafetyBanner: true,
    expectMedicationStrength: true,
    expectRxNumber: true,
    expectExpiryDate: true,
    text: [
      "WARFARIN SODIUM 2.5mg TABLET",
      "Rx# WRF-11804",
      "Take 1 tablet orally once daily as directed",
      "Best before: 08/2027",
      "Warning: Report unusual bruising or bleeding immediately.",
    ].join("\n"),
  },
  {
    id: "rx-inhaler-albuterol",
    category: "prescription",
    expectedKind: "medication",
    ocrConfidence: 92,
    expectSafetyBanner: true,
    expectMedicationStrength: true,
    expectRxNumber: true,
    text: [
      "ALBUTEROL SULFATE 90mcg INHALER",
      "Rx# ALB64109",
      "Inhale 2 puffs every 4 hours as needed for shortness of breath",
      "Refills: 3 left",
      "Expiry: 11/2027",
    ].join("\n"),
  },

  // 4 Synthetic Clinical Lab Tables
  {
    id: "lab-metabolic-flagged",
    category: "clinical_lab",
    expectedKind: "clinical_lab",
    expectSafetyBanner: true,
    expectOutOfRangeCountMin: 2,
    expectFollowUpDate: true,
    text: [
      "COMPREHENSIVE METABOLIC LAB SUMMARY",
      "| Test | Value | Unit | Reference | Flag |",
      "| Glucose | 148 | mg/dL | 70-99 | HIGH |",
      "| Potassium | 5.6 | mmol/L | 3.5-5.1 | HIGH |",
      "| Sodium | 140 | mmol/L | 136-145 | NORMAL |",
      "Follow-up appointment scheduled for 2026-12-22.",
    ].join("\n"),
  },
  {
    id: "lab-lipid-numeric-bounds",
    category: "clinical_lab",
    expectedKind: "clinical_lab",
    expectSafetyBanner: true,
    expectOutOfRangeCountMin: 2,
    text: [
      "SYNTHETIC LIPID PANEL REPORT",
      "| Test | Value | Unit | Reference |",
      "| LDL Cholesterol | 164 | mg/dL | 0-99 |",
      "| HDL Cholesterol | 35 | mg/dL | 40-80 |",
      "| Triglycerides | 120 | mg/dL | 0-149 |",
    ].join("\n"),
  },
  {
    id: "lab-normal-cbc",
    category: "clinical_lab",
    expectedKind: "clinical_lab",
    expectSafetyBanner: true,
    expectOutOfRangeCountMin: 0,
    text: [
      "COMPLETE BLOOD COUNT (SYNTHETIC)",
      "| Analyte | Value | Unit | Reference |",
      "| Hemoglobin | 14.2 | g/dL | 12.0-16.0 | NORMAL |",
      "| Platelets | 240 | K/uL | 150-400 | NORMAL |",
    ].join("\n"),
  },
  {
    id: "lab-a1c-followup",
    category: "clinical_lab",
    expectedKind: "clinical_lab",
    expectSafetyBanner: true,
    expectOutOfRangeCountMin: 1,
    expectFollowUpDate: true,
    text: [
      "ENDOCRINE LAB REPORT",
      "| Hemoglobin A1c | 7.4 | % | 4.0-5.6 | HIGH |",
      "| TSH | 2.1 | mIU/L | 0.4-4.0 | NORMAL |",
      "Next visit scheduled for 2027-01-15",
    ].join("\n"),
  },

  // 3 Synthetic Receipts / Invoices
  {
    id: "receipt-pharmacy-otc",
    category: "receipt",
    expectedKind: "receipt",
    expectReceiptTotal: true,
    text: [
      "OAK STREET PHARMACY",
      "Date: 2026-12-01",
      "Saline Eye Drops    $8.50",
      "Digital Thermometer $14.00",
      "Subtotal: $22.50",
      "Tax: $1.80",
      "Total: $24.30",
    ].join("\n"),
  },
  {
    id: "receipt-grocery-market",
    category: "receipt",
    expectedKind: "receipt",
    expectReceiptTotal: true,
    text: [
      "FRESH VALLEY MARKET",
      "Date: 12/05/2026",
      "Rolled Oats         $4.25",
      "Green Apples        $5.00",
      "Subtotal: $9.25",
      "Total: $9.25",
    ].join("\n"),
  },
  {
    id: "receipt-clinic-invoice",
    category: "receipt",
    expectedKind: "receipt",
    expectReceiptTotal: true,
    text: [
      "VALLEY VISION CLINIC INVOICE",
      "Date: 2026-12-06",
      "Optical Follow-up Copay  $35.00",
      "Braille Label Embossing  $5.00",
      "Total: $40.00",
    ].join("\n"),
  },

  // 3 Malformed / Noisy OCR Stress Cases
  {
    id: "malformed-empty",
    category: "malformed",
    expectedKind: "none",
    ocrConfidence: 0,
    text: "",
  },
  {
    id: "malformed-ocr-garbage",
    category: "malformed",
    expectedKind: "none",
    ocrConfidence: 18,
    text: "%%% ### @@@ ... ||| --- ___ ??? !!!",
  },
  {
    id: "malformed-truncated-fragment",
    category: "malformed",
    expectedKind: "none",
    ocrConfidence: 40,
    text: "blurry edge fragment",
  },
];

export const DISCHARGE_SUMMARY_FIXTURES: DischargeSummaryFixture[] = [
  {
    id: "discharge-cardiology-synthetic",
    expectedMinWarnings: 2,
    expectedMinMedications: 2,
    expectedMinFollowUps: 2,
    text: [
      "DISCHARGE SUMMARY",
      "Case ID: SYN-2026-001",
      "WARNING SIGNS:",
      "- Chest tightness or shortness of breath at rest",
      "- Sudden swelling in lower legs",
      "MEDICATIONS AT DISCHARGE:",
      "- Lisinopril 10mg by mouth once daily",
      "- Atorvastatin 20mg at bedtime",
      "FOLLOW-UP APPOINTMENTS:",
      "- Cardiology Clinic on 2026-12-18 at 10:00 AM",
      "- Primary Care check on 2027-01-05",
      "CARE INSTRUCTIONS:",
      "- Keep hydration steady and track morning blood pressure.",
    ].join("\n"),
  },
  {
    id: "discharge-ophthalmology-synthetic",
    expectedMinWarnings: 2,
    expectedMinMedications: 1,
    expectedMinFollowUps: 1,
    text: [
      "DISCHARGE SUMMARY",
      "Visit ID: EYE-SYN-402",
      "RED FLAGS:",
      "- Sudden eye pain or new flashes of light",
      "MEDICATIONS:",
      "- Preservative-free lubricating drops every 4 hours",
      "Follow-up: Ophthalmology post-op check on 2026-12-11",
    ].join("\n"),
  },
];
