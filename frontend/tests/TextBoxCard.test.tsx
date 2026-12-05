import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TextBoxCard } from "@/components/TextBoxCard";

function makeWords(count: number): string {
  return Array.from({ length: count }, (_, idx) => `token${idx + 1}`).join(" ");
}

describe("TextBoxCard", () => {
  it("renders empty state with 0 words counter", () => {
    const onChange = vi.fn();
    render(<TextBoxCard index={0} value="" onChange={onChange} />);

    expect(screen.getByLabelText("Passage 1")).toBeInTheDocument();
    expect(screen.getByTestId("passage-counter-1")).toHaveTextContent(
      "0 words • Needs 150–250"
    );
    expect(
      screen.getByText("Enter 150–250 words to analyze.")
    ).toBeInTheDocument();
  });

  it("renders too_short amber feedback and calls onChange on input", () => {
    const onChange = vi.fn();
    render(
      <TextBoxCard
        index={1}
        value="one two three"
        onChange={onChange}
      />
    );

    expect(screen.getByTestId("passage-counter-2")).toHaveTextContent(
      "3 words • Too short (150–250)"
    );
    expect(
      screen.getByText("147 more words needed (minimum 150).")
    ).toBeInTheDocument();

    const textarea = screen.getByLabelText("Passage 2");
    fireEvent.change(textarea, { target: { value: "updated text" } });
    expect(onChange).toHaveBeenCalledWith(1, "updated text");
  });

  it("renders valid emerald status when word count is between 150 and 250", () => {
    render(
      <TextBoxCard
        index={2}
        value={makeWords(190)}
        onChange={vi.fn()}
      />
    );

    expect(screen.getByTestId("passage-counter-3")).toHaveTextContent(
      "190 words • Valid (150–250)"
    );
    expect(screen.getByText("Valid (150–250)")).toBeInTheDocument();
  });

  it("renders too_long warning and serverError override when present", () => {
    const { rerender } = render(
      <TextBoxCard
        index={3}
        value={makeWords(255)}
        onChange={vi.fn()}
      />
    );

    expect(screen.getByTestId("passage-counter-4")).toHaveTextContent(
      "255 words • Too long (150–250)"
    );
    expect(
      screen.getByText("5 words over the 250-word limit.")
    ).toBeInTheDocument();

    rerender(
      <TextBoxCard
        index={3}
        value={makeWords(255)}
        onChange={vi.fn()}
        serverError="Passage 4 rejected by server."
      />
    );

    expect(
      screen.getByText("Passage 4 rejected by server.")
    ).toBeInTheDocument();
  });
});
