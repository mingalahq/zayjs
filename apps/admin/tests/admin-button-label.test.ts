import { describe, expect, it } from "vitest";
import {
  saveButtonLabelResolver,
  getSaveButtonLabel,
} from "../src/shared/lib/button-label";

describe("getSaveButtonLabel", () => {
  it("shows Saving while a mutation is pending", () => {
    expect(getSaveButtonLabel(true, false)).toBe("Saving...");
    expect(getSaveButtonLabel(true, true)).toBe("Saving...");
  });

  it("shows Save Changes for edits and Create for new records", () => {
    expect(getSaveButtonLabel(false, true)).toBe("Save Changes");
    expect(getSaveButtonLabel(false, false)).toBe("Create");
  });

  it("creates label resolvers with custom labels", () => {
    const getRegionLabel = saveButtonLabelResolver({
      pending: "Saving...",
      editing: "Save Region",
      create: "Create Region",
    });

    expect(getRegionLabel(true, false)).toBe("Saving...");
    expect(getRegionLabel(false, true)).toBe("Save Region");
    expect(getRegionLabel(false, false)).toBe("Create Region");
  });
});
