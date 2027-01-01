import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  Badge,
  Button,
  Checkbox,
  IconButton,
  Input,
  Label,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectItem,
  Separator,
  Skeleton,
  Spinner,
  Switch,
  Textarea,
} from "../src/index.js";

describe("ZayUI Phase 1 Primitives", () => {
  describe("Button & IconButton", () => {
    it("renders variants, forwards click events, and disables with aria-busy when loading", async () => {
      const user = userEvent.setup();
      const onClick = vi.fn();

      const { rerender } = render(
        <Button variant="danger" size="sm" onClick={onClick}>
          Delete
        </Button>,
      );

      const btn = screen.getByRole("button", { name: "Delete" });
      expect(btn).toHaveAttribute("type", "button");
      expect(btn.className).toContain("var(--zay-danger");
      await user.click(btn);
      expect(onClick).toHaveBeenCalledTimes(1);

      rerender(
        <Button loading onClick={onClick}>
          Saving
        </Button>,
      );
      const loadingBtn = screen.getByRole("button", { name: /Saving/ });
      expect(loadingBtn).toBeDisabled();
      expect(loadingBtn).toHaveAttribute("aria-busy", "true");
      await user.click(loadingBtn);
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("renders IconButton with required accessible label", () => {
      render(<IconButton aria-label="Close panel">X</IconButton>);
      expect(screen.getByRole("button", { name: "Close panel" })).toBeInTheDocument();
    });
  });

  describe("Input, Textarea, Label & Separator", () => {
    it("sets aria-invalid and data-invalid when invalid is true", () => {
      render(
        <div>
          <Label htmlFor="email-input" required>
            Email
          </Label>
          <Input id="email-input" invalid placeholder="you@example.com" />
          <Textarea aria-label="Notes" invalid />
          <Separator />
        </div>,
      );

      const input = screen.getByLabelText(/Email/);
      expect(input).toHaveAttribute("aria-invalid", "true");
      expect(input).toHaveAttribute("data-invalid");

      const textarea = screen.getByLabelText("Notes");
      expect(textarea).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByRole("separator")).toBeInTheDocument();
    });
  });

  describe("Checkbox (controlled, uncontrolled, indeterminate)", () => {
    it("supports uncontrolled defaultChecked and controlled onCheckedChange", async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();

      render(
        <div>
          <Checkbox defaultChecked label="Uncontrolled" />
          <Checkbox checked={false} onCheckedChange={onChange} label="Controlled" />
          <Checkbox indeterminate label="Mixed" />
        </div>,
      );

      const uncontrolled = screen.getByRole("checkbox", { name: "Uncontrolled" });
      expect(uncontrolled).toBeChecked();
      await user.click(uncontrolled);
      expect(uncontrolled).not.toBeChecked();

      const controlled = screen.getByRole("checkbox", { name: "Controlled" });
      await user.click(controlled);
      expect(onChange).toHaveBeenCalledWith(true);

      const mixed = screen.getByRole("checkbox", { name: "Mixed" });
      expect(mixed).toHaveAttribute("aria-checked", "mixed");
    });
  });

  describe("RadioGroup & Switch", () => {
    it("navigates RadioGroup with keyboard arrows and toggles Switch", async () => {
      const user = userEvent.setup();
      const onRadio = vi.fn();
      const onSwitch = vi.fn();

      render(
        <div>
          <RadioGroup defaultValue="a" onValueChange={onRadio} aria-label="Shipping">
            <RadioGroupItem value="a" label="Standard" />
            <RadioGroupItem value="b" label="Express" />
          </RadioGroup>
          <Switch defaultChecked={false} onCheckedChange={onSwitch} label="Auto-save" />
        </div>,
      );

      const standard = screen.getByRole("radio", { name: "Standard" });
      expect(standard).toBeChecked();
      standard.focus();
      await user.keyboard("{ArrowDown}");
      expect(onRadio).toHaveBeenCalledWith("b");

      const toggle = screen.getByRole("switch", { name: "Auto-save" });
      await user.click(toggle);
      expect(onSwitch).toHaveBeenCalledWith(true);
    });
  });

  describe("Select", () => {
    it("selects an option via keyboard/click and supports uncontrolled defaultValue", async () => {
      const user = userEvent.setup();
      const onValueChange = vi.fn();

      render(
        <Select
          defaultValue="usd"
          onValueChange={onValueChange}
          aria-label="Currency"
          options={[
            { value: "usd", label: "USD" },
            { value: "mmk", label: "MMK" },
          ]}
        />,
      );

      const trigger = screen.getByRole("combobox", { name: "Currency" });
      expect(trigger).toHaveTextContent("USD");
      await user.click(trigger);
      const mmkOption = await screen.findByRole("option", { name: "MMK" });
      await user.click(mmkOption);
      expect(onValueChange).toHaveBeenCalledWith("mmk");
    });

    it("renders human-readable labels when composed with SelectItem children", () => {
      render(
        <Select defaultValue="usd" aria-label="Composed currency">
          <SelectItem value="usd">US Dollar</SelectItem>
          <SelectItem value="mmk">Myanmar Kyat</SelectItem>
        </Select>,
      );

      expect(screen.getByRole("combobox", { name: "Composed currency" })).toHaveTextContent(
        "US Dollar",
      );
    });
  });

  describe("Input password visibility toggle", () => {
    it("toggles between password and text with accessible button state", async () => {
      const user = userEvent.setup();

      render(<Input type="password" aria-label="Password" defaultValue="secret123" />);

      const input = screen.getByLabelText("Password");
      expect(input).toHaveAttribute("type", "password");

      const toggle = screen.getByRole("button", { name: "Show password" });
      expect(toggle).toHaveAttribute("aria-pressed", "false");

      await user.click(toggle);
      expect(input).toHaveAttribute("type", "text");
      expect(screen.getByRole("button", { name: "Hide password" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );

      await user.click(screen.getByRole("button", { name: "Hide password" }));
      expect(input).toHaveAttribute("type", "password");
    });

    it("omits the toggle button when showPasswordToggle is false or type is not password", () => {
      render(
        <div>
          <Input type="password" showPasswordToggle={false} aria-label="Hidden toggle" />
          <Input type="text" aria-label="Plain text" />
        </div>,
      );

      expect(screen.queryByRole("button", { name: "Show password" })).not.toBeInTheDocument();
    });
  });

  describe("Badge, Skeleton & Spinner", () => {
    it("renders accessible Spinner status and Badge variants", () => {
      render(
        <div>
          <Badge variant="success">Active</Badge>
          <Skeleton data-testid="skel" variant="circular" className="h-8 w-8" />
          <Spinner label="Loading orders" />
        </div>,
      );

      expect(screen.getByText("Active")).toBeInTheDocument();
      expect(screen.getByTestId("skel")).toHaveAttribute("aria-hidden", "true");
      expect(screen.getByRole("status", { name: "Loading orders" })).toBeInTheDocument();
    });
  });
});
