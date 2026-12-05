import { z } from "zod";

// D-07 #9: whole number from 1 to 99.
export const quantitySchema = z.number().int().min(1).max(99);

export const basketItemSchema = z.object({
  productId: z.string().min(1),
  quantity: quantitySchema,
});

// F2: at least one line, and a product may appear only once.
export const itemsSchema = z
  .array(basketItemSchema)
  .min(1, "Add at least one item.")
  .refine((items) => new Set(items.map((i) => i.productId)).size === items.length, {
    message: "Each product can only appear once.",
  });

export type BasketItem = z.infer<typeof basketItemSchema>;
