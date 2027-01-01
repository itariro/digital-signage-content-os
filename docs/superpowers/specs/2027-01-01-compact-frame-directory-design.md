# Compact Frame Directory Design

## Goal

Make the frame picker compact and cohesive while keeping selection, identification, and navigation clear.

## Existing context

The frame picker is a 54rem popover with a two-column card grid. A separate row beneath each card contains layout assignment and copy, edit, and open actions. Output information is also rendered outside the card.

## Design

- Reduce the popover maximum width to about 28rem while retaining a viewport-relative width on small screens.
- Use a single-column list of compact frame cards.
- Use a denser card presentation in the picker: reduce card padding and preview width, and tighten the vertical spacing without removing frame details.
- Make the footer close to half its previous height by using 24px icon controls on fine pointers and retaining 44px targets on coarse pointers.
- Keep search, type filters, selection, loading/error states, and physical/virtual frame support.
- Remove per-frame layout assignment from the picker. Keep the current layout as identifying information when available.
- Move copy URL, edit, and open-display actions into each card, separate from its selectable area.
- Put current output information inside its card. For the selected frame, also show available enrollment sync state and last-sync information. Use the existing frame output and enrollment summaries; omit unavailable telemetry without error.
- Preserve existing navigation and copy/edit behavior. Leave frame management and layout assignment elsewhere unchanged.

## Implementation boundaries

Extend the shared `FrameCard` with optional, accessible action and telemetry content plus an opt-in compact presentation. The picker supplies these only where needed; workspace cards keep their existing compact behavior. No API changes are required.

## Validation

Test that picker cards contain the actions and output/sync information, that the local layout selector is absent, and that selecting a frame still works. In the browser, verify the desktop card/footer footprint and confirm the narrower popover fits a mobile viewport without horizontal overflow. Run the focused directory tests, TypeScript check, and production build.
