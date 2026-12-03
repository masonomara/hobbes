"use client";

import { useState } from "react";
import type { Tables } from "@/types/database";
import {
  addPersona,
  updatePersona,
  deletePersona,
} from "@/app/actions/personas";
import Modal from "./Modal";
import { Input, Textarea } from "./Input";
import styles from "./PersonaEditModal.module.css";

type PersonaRow = Tables<"personas">;

interface EditProps {
  persona: PersonaRow;
  onClose: () => void;
  onSaved: (saved: PersonaRow) => void;
  onDeleted: () => void;
}

interface CreateProps {
  persona: null;
  userId: string;
  sortOrder: number;
  onClose: () => void;
  onSaved: (saved: PersonaRow) => void;
  onDeleted?: never;
}

type Props = EditProps | CreateProps;

export default function PersonaEditModal(props: Props) {
  const { persona, onClose, onSaved } = props;

  const [label, setLabel] = useState(persona?.label ?? "");
  const [ally, setAlly] = useState(!!persona?.accessibility);
  const [weight, setWeight] = useState(persona?.weight ?? 0);
  const [description, setDescription] = useState(persona?.description ?? "");
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    const fields = {
      label,
      weight,
      description,
      accessibility: ally ? "screen_reader" : null,
    };
    if (persona === null) {
      const created = await addPersona(props.userId, props.sortOrder, fields);
      if (created) onSaved(created);
    } else {
      await updatePersona(persona.id, fields);
      onSaved({ ...persona, ...fields });
    }
    setSaving(false);
  }

  async function handleDelete() {
    if (persona === null) return;
    await deletePersona(persona.id);
    props.onDeleted();
  }

  return (
    <Modal
      title={persona === null ? "New Persona" : "Edit Persona"}
      onClose={onClose}
      primaryAction={{
        label: saving ? "Saving…" : "Save",
        onClick: handleSave,
        disabled: saving,
      }}
      secondaryAction={{ label: "Cancel", onClick: onClose }}
      dangerAction={
        persona !== null
          ? { label: "Delete", onClick: handleDelete }
          : undefined
      }
    >
      <Input
        label="Name:"
        labelStyle={{ minWidth: 53 }}
        value={label}
        onChange={(e) => setLabel(e.target.value)}
      />

      <div className={styles.toggleField}>
        <label className={styles.fieldLabel} style={{ width: "53px" }}>
          A11y:
        </label>
        <div className={styles.toggle}>
          <button
            className={`${styles.toggleBtn} ${ally ? styles.active : ""}`}
            onClick={() => setAlly(true)}
          >
            Yes
          </button>
          &nbsp;/&nbsp;
          <button
            className={`${styles.toggleBtn} ${!ally ? styles.active : ""}`}
            onClick={() => setAlly(false)}
          >
            No
          </button>
        </div>
      </div>

      <Input
        label="Weight:"
        type="number"
        min={0}
        step={0.1}
        value={weight}
        onChange={(e) => setWeight(Number(e.target.value))}
      />

      <Textarea
        label="Description:"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        rows={4}
      />
    </Modal>
  );
}
