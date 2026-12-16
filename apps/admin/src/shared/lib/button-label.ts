type SaveButtonLabelResolver = (
  isPending: boolean,
  isEditing: boolean,
) => string;

interface SaveButtonLabels {
  pending: string;
  editing: string;
  create: string;
}

export function saveButtonLabelResolver(
  labels: SaveButtonLabels,
): SaveButtonLabelResolver {
  return (isPending, isEditing) => {
    if (isPending) {
      return labels.pending;
    }

    if (isEditing) {
      return labels.editing;
    }

    return labels.create;
  };
}

export const getSaveButtonLabel: SaveButtonLabelResolver =
  saveButtonLabelResolver({
    pending: "Saving...",
    editing: "Save Changes",
    create: "Create",
  });
