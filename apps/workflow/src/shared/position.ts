import { z } from "zod";

export const positionName = z
  .string()
  .trim()
  .min(1, "役職名を入力してください。");
