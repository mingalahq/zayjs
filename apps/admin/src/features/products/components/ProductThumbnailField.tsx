import {
  IconPhoto as ImageIcon,
  IconTrash as Trash2,
  IconUpload as Upload,
} from "@tabler/icons-react";
import { Button, Field, Input, useToast } from "@zay/ui";
import { useState } from "react";
import { uploadAdminFile } from "@/shared/api/client";
import { getErrorMessage } from "@/shared/lib/format";

interface ProductThumbnailFieldProps {
  value: string;
  onChange: (nextValue: string) => void;
  error?: string;
  disabled?: boolean;
}

export function ProductThumbnailField({
  value,
  onChange,
  error,
  disabled = false,
}: ProductThumbnailFieldProps) {
  const { toast } = useToast();

  const [uploading, setUploading] = useState(false);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) {
      return;
    }

    setUploading(true);

    try {
      const uploaded = await uploadAdminFile(file, "products");

      onChange(uploaded.url);
      toast.success("Image uploaded successfully.");
    } catch (err) {
      toast.error("Unable to upload image.", {
        description: getErrorMessage(err),
      });
    } finally {
      setUploading(false);
    }
  };

  const trimmed = value.trim();

  return (
    <Field label="Thumbnail Image" error={error}>
      <div className="space-y-2.5">
        {trimmed ? (
          <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            {failedSrc !== trimmed ? (
              <img
                src={trimmed}
                alt="Product thumbnail preview"
                onError={() => setFailedSrc(trimmed)}
                className="h-36 w-full object-cover"
              />
            ) : (
              <div className="flex h-36 w-full flex-col items-center justify-center gap-1.5 text-xs text-slate-400">
                <ImageIcon className="h-5 w-5" />
                <span>Image could not be loaded</span>
              </div>
            )}
            {!disabled && (
              <div className="absolute top-2 right-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => onChange("")}
                  aria-label="Remove thumbnail image"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <ImageIcon className="h-4 w-4" />
              No image selected
            </span>
          </div>
        )}

        <div className="flex items-center gap-3">
          <Input
            value={value}
            disabled={disabled || uploading}
            onChange={(e) => onChange(e.target.value)}
            placeholder="/uploads/... or https://..."
          />
          <label
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-200 ${
              disabled || uploading ? "pointer-events-none opacity-60" : "cursor-pointer"
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            {uploading ? "Uploading..." : "Upload"}
            <input
              type="file"
              accept="image/*"
              disabled={disabled || uploading}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                void handleFileUpload(file);
              }}
            />
          </label>
        </div>
      </div>
    </Field>
  );
}
