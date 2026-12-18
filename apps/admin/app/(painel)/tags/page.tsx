'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Button, Card, SelectField, Spinner, TextField } from '@openstream/ui';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAdmin } from '@/components/admin-context';
import { TAG_KIND_LABELS } from '@/components/catalog-labels';
import { api, errorMessage } from '@/lib/api';

type Tag = Schemas['TagDto'];
type Kind = Schemas['TagInputDto']['kind'];

/** Tags editoriais, temas e demografia, aplicadas na página de cada título. */
export default function TagsPage() {
  const admin = useAdmin();
  const manage = admin.can('catalog.manage');
  const [tags, setTags] = useState<Tag[] | null>(null);
  const [editing, setEditing] = useState<Tag | null>(null);
  const [form, setForm] = useState({ namePt: '', nameEn: '', kind: 'theme' as Kind });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(() => {
    unwrap(api.GET('/v1/admin/catalog/tags'))
      .then(setTags)
      .catch((e) => setMessage({ tone: 'error', text: errorMessage(e) }));
  }, []);
  useEffect(load, [load]);

  function startEdit(tag: Tag | null) {
    setEditing(tag);
    setForm(
      tag
        ? { namePt: tag.namePt, nameEn: tag.nameEn ?? '', kind: tag.kind as Kind }
        : { namePt: '', nameEn: '', kind: 'theme' },
    );
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    const body = {
      kind: form.kind,
      namePt: form.namePt.trim(),
      ...(form.nameEn.trim() ? { nameEn: form.nameEn.trim() } : {}),
    };
    try {
      if (editing) {
        await unwrap(
          api.PATCH('/v1/admin/catalog/tags/{id}', { params: { path: { id: editing.id } }, body }),
        );
      } else {
        await unwrap(api.POST('/v1/admin/catalog/tags', { body }));
      }
      setMessage({ tone: 'success', text: editing ? 'Tag salva.' : 'Tag criada.' });
      startEdit(null);
      load();
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  async function remove(tag: Tag) {
    if (!window.confirm(`Excluir a tag "${tag.namePt}"? Ela sai de ${tag.titleCount} título(s).`)) {
      return;
    }
    setBusy(true);
    try {
      await unwrap(api.DELETE('/v1/admin/catalog/tags/{id}', { params: { path: { id: tag.id } } }));
      setMessage({ tone: 'success', text: 'Tag excluída.' });
      load();
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Tags</h1>
        <p className="mt-1 text-sm text-muted">
          Tags aparecem na página do título e ajudam a busca. Aplique-as na curadoria de cada
          título.
        </p>
      </div>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {manage && (
        <Card>
          <h2 className="font-semibold">{editing ? `Editar "${editing.namePt}"` : 'Nova tag'}</h2>
          <form onSubmit={save} className="mt-3 flex flex-wrap items-end gap-3">
            <div className="w-56">
              <TextField
                label="Nome em português"
                value={form.namePt}
                onChange={(e) => setForm({ ...form, namePt: e.target.value })}
                maxLength={80}
                required
              />
            </div>
            <div className="w-56">
              <TextField
                label="Nome em inglês (opcional)"
                value={form.nameEn}
                onChange={(e) => setForm({ ...form, nameEn: e.target.value })}
                maxLength={80}
              />
            </div>
            <div className="w-44">
              <SelectField
                label="Tipo"
                value={form.kind}
                onChange={(e) => setForm({ ...form, kind: e.target.value as Kind })}
              >
                {Object.entries(TAG_KIND_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </SelectField>
            </div>
            <Button type="submit" loading={busy} disabled={!form.namePt.trim()}>
              {editing ? 'Salvar tag' : 'Criar tag'}
            </Button>
            {editing && (
              <Button variant="ghost" onClick={() => startEdit(null)}>
                Cancelar
              </Button>
            )}
          </form>
        </Card>
      )}
      {!tags ? (
        <Spinner />
      ) : tags.length === 0 ? (
        <p className="text-sm text-muted">Nenhuma tag cadastrada.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-muted">
            <tr>
              <th className="py-2">Nome</th>
              <th>Em inglês</th>
              <th>Tipo</th>
              <th>Títulos</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {tags.map((tag) => (
              <tr key={tag.id}>
                <td className="py-2 font-medium">{tag.namePt}</td>
                <td>{tag.nameEn ?? '—'}</td>
                <td>{TAG_KIND_LABELS[tag.kind] ?? tag.kind}</td>
                <td>{tag.titleCount}</td>
                <td className="space-x-2 text-right">
                  {manage && (
                    <>
                      <Button
                        variant="ghost"
                        aria-label={`Editar ${tag.namePt}`}
                        onClick={() => startEdit(tag)}
                      >
                        Editar
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={busy}
                        aria-label={`Excluir ${tag.namePt}`}
                        onClick={() => remove(tag)}
                      >
                        Excluir
                      </Button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
