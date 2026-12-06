import type { FormField } from "./requestForm";

export const requestPayloadCellCodePoints = 24_000;
export const requestPayloadCellCount = 24;
const minimumRowSize =
  JSON.stringify({ id: "00000000-0000-0000-0000-000000000000", values: {} })
    .length + 1;
export const requestMaximumRows = Math.floor(
  (requestPayloadCellCodePoints * requestPayloadCellCount) / minimumRowSize,
);

export function initialRequestRowsFit(fields: FormField[]) {
  const count = fields.reduce(
    (count, field) =>
      count + (field.type === "repeat" ? Number(field.initial ?? 0) : 0),
    0,
  );
  return count <= requestMaximumRows;
}
