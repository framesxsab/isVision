import { describe, expect, it } from "vitest";
import { createAccessibleDocument, generateBlockId } from "../core/document/AccessibleDocument";
import { clinicDischargeSummaryPlugin } from "./examples/clinicDischargeSummaryPlugin";
import { createPluginRegistry } from "./pluginRegistry";
import {
  ISVISION_SDK_VERSION,
  type DocumentParserPlugin,
  type VisionRecognitionPlugin,
} from "./types";

describe("isVision Open-Source Plugin SDK Registry", () => {
  it("pre-registers built-in adapters and example discharge plugin cleanly", () => {
    const registry = createPluginRegistry({ registerBuiltins: true });
    const all = registry.listPlugins();

    expect(all.some((p) => p.id === "builtin.offline-ocr")).toBe(true);
    expect(all.some((p) => p.id === "builtin.high-stakes-clinical-parser")).toBe(true);
    expect(all.some((p) => p.id === "example.clinic-discharge-summary")).toBe(true);
    expect(all.some((p) => p.id === "builtin.spatial-default")).toBe(true);
    expect(all.some((p) => p.id === "builtin.spatial-clinical-calm")).toBe(true);

    const swapped = registry.setActiveSpatialCueProfile("builtin.spatial-clinical-calm");
    expect(swapped?.id).toBe("builtin.spatial-clinical-calm");
    expect(registry.getActiveSpatialCueProfile()?.stereoSpread).toBe(0.65);
  });

  it("rejects plugins with incompatible SDK versions and supports unregistration", () => {
    const registry = createPluginRegistry({ registerBuiltins: false });
    const badPlugin = {
      id: "thirdparty.old-parser",
      name: "Outdated Parser",
      version: "0.1.0",
      sdkVersion: "0.5.0",
      kind: "document_parser",
      description: "Incompatible version",
      supportedExtensions: [".txt"],
      canParse: () => true,
      parse: () => createAccessibleDocument({ sourceType: "manual" }, []),
    } as unknown as DocumentParserPlugin;

    expect(() => registry.registerDocumentParser(badPlugin)).toThrow(/Incompatible SDK version/);

    const validPlugin: DocumentParserPlugin = {
      id: "thirdparty.good-parser",
      name: "Good Parser",
      version: "1.0.0",
      sdkVersion: ISVISION_SDK_VERSION,
      kind: "document_parser",
      description: "Compatible parser",
      supportedExtensions: [".txt"],
      canParse: () => true,
      parse: (input) =>
        createAccessibleDocument({ sourceType: "manual" }, [
          { id: generateBlockId("p"), type: "paragraph", text: input.text },
        ]),
    };

    registry.registerDocumentParser(validPlugin);
    expect(registry.listPlugins("document_parser")).toHaveLength(1);
    expect(registry.unregister("thirdparty.good-parser")).toBe(true);
    expect(registry.listPlugins("document_parser")).toHaveLength(0);
  });

  it("isolates synchronous and async plugin errors without throwing", async () => {
    const registry = createPluginRegistry({ registerBuiltins: true });

    const crashingParser: DocumentParserPlugin = {
      id: "thirdparty.crashing-parser",
      name: "Crashing Parser",
      version: "1.0.0",
      sdkVersion: ISVISION_SDK_VERSION,
      kind: "document_parser",
      description: "Simulates buggy external plugin",
      supportedExtensions: [".txt"],
      canParse: () => true,
      parse: () => {
        throw new Error("Simulated parser crash");
      },
    };
    registry.registerDocumentParser(crashingParser);

    const parserResult = await registry.runDocumentParser("thirdparty.crashing-parser", {
      text: "hello",
    });
    expect(parserResult.ok).toBe(false);
    expect(parserResult.error).toContain("Simulated parser crash");

    const crashingVision: VisionRecognitionPlugin = {
      id: "thirdparty.crashing-vision",
      name: "Crashing Vision Plugin",
      version: "1.0.0",
      sdkVersion: ISVISION_SDK_VERSION,
      kind: "vision_recognition",
      description: "Simulates async vision rejection",
      isOfflineCapable: true,
      requiresWebGpu: false,
      async recognize() {
        throw new Error("Simulated WebGPU adapter lost");
      },
    };
    registry.registerVisionPlugin(crashingVision);

    const visionResult = await registry.runVisionRecognition("thirdparty.crashing-vision", {
      image: "data:image/png;base64,iVBORw0KGgo=",
    });
    expect(visionResult.ok).toBe(false);
    expect(visionResult.error).toContain("Simulated WebGPU adapter lost");
  });

  it("executes dogfooded built-in clinical parser and example discharge parser via registry", async () => {
    const registry = createPluginRegistry({ registerBuiltins: true });

    const rxRes = await registry.runDocumentParser("builtin.high-stakes-clinical-parser", {
      text: "LISINOPRIL 10mg TABLET\nRx# RX482910\nTake 1 tablet by mouth once daily",
      ocrConfidence: 70,
    });
    expect(rxRes.ok).toBe(true);
    expect(rxRes.data?.blocks.some((b) => b.metadata?.highStakesHighlights === true)).toBe(
      true
    );

    const dischargeRes = await registry.runDocumentParser(clinicDischargeSummaryPlugin.id, {
      text: "DISCHARGE SUMMARY\nWARNING SIGNS:\n- Shortness of breath\nMEDICATIONS AT DISCHARGE:\n- Aspirin 81mg daily\nFOLLOW-UP:\n- Primary Care in 7 days",
    });
    expect(dischargeRes.ok).toBe(true);
    expect(dischargeRes.data?.blocks.some((b) => b.type === "warning")).toBe(true);
    expect(dischargeRes.data?.blocks.some((b) => b.type === "list")).toBe(true);
  });
});
