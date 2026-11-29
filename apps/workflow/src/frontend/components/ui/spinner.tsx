import { cn } from "cn";
import { LoaderCircle } from "lucide-react";
import type { ComponentProps } from "react";

export function Spinner({ className, ...props }: ComponentProps<"svg">) {
  return (
    <LoaderCircle
      data-slot="spinner"
      aria-hidden="true"
      className={cn("size-4 motion-safe:animate-spin", className)}
      {...props}
    />
  );
}
