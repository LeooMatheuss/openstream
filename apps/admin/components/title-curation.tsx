'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Badge, Button, Card, Checkbox, SelectField, Spinner } from '@openstream/ui';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { FORMAT_LABELS, FORMATS_BY_KIND, RELATION_LABELS, TAG_KIND_LABELS } from './catalog-labels';
import { TitlePicker } from './title-picker';

type Curation = Schemas['TitleCurationDto'];
type Tag = Schemas['TagDto'];
type Relation = Schemas['AddRelationDto']['relation'];
type Format = NonNullable<Schemas['SetTitleAttributesDto']['format']>;

/**
 * Curadoria do título (ADR 0035): anime e formato, tags, relações com outros títulos, franquias e
 * coleção. A edição exige `catalog.manage`.
 */
export function TitleCuration({ titleId, manage }: { titleId: string; manage: boolean }) {
  const [curation, setCuration] = useState<Curation | null>(null);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const path = { params: { path: { id: titleId } } };
  const load = useCallback(() => {
    unwrap(api.GET('/v1/admin/catalog/titles/{id}/curation', { params: { path: { id: titleId } } }))
      .then(setCuration)
      .catch((e) => setMessage({ tone: 'error', text: errorMessage(e) }));
    unwrap(api.GET('/v1/admin/catalog/tags'))
      .then(setAllTags)
      .catch(() => setAllTags([]));
  }, [titleId]);
  useEffect(load, [load]);

  async function run(call: () => Promise<Curation>, success: string) {
    setBusy(true);
    setMessage(null);
    try {
      setCuration(await call());
      setMessage({ tone: 'success', text: success });
    } catch (e) {
      setMessage({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  if (!curation) return message ? <Alert tone="error">{message.text}</Alert> : <Spinner />;

  return (
    <Card>
      <h2 className="font-semibold">Curadoria</h2>
      <p className="mt-1 text-sm text-muted">
        Anime, formato, tags e relações são decididos aqui; a sincronização com o TMDB não muda
        essas escolhas.
      </p>
      {message && (
        <div className="mt-3">
          <Alert tone={message.tone}>{message.text}</Alert>
        </div>
      )}

      <Attributes
        curation={curation}
        manage={manage}
        busy={busy}
        onSave={(isAnime, format) =>
          run(
            () =>
              unwrap(
                api.PATCH('/v1/admin/catalog/titles/{id}/attributes', {
                  ...path,
                  body: { isAnime, format },
                }),
              ),
            'Anime e formato salvos.',
          )
        }
      />

      <TagsEditor
        curation={curation}
        allTags={allTags}
        manage={manage}
        busy={busy}
        onSave={(tagIds) =>
          run(
            () =>
              unwrap(api.PUT('/v1/admin/catalog/titles/{id}/tags', { ...path, body: { tagIds } })),
            'Tags salvas.',
          )
        }
      />

      <section className="mt-6 space-y-3" aria-labelledby="relacoes">
        <h3 id="relacoes" className="font-medium">
          Relações com outros títulos
        </h3>
        {curation.relations.length === 0 ? (
          <p className="text-sm text-muted">Nenhuma relação.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {curation.relations.map((r) => (
              <li key={r.title.id} className="flex flex-wrap items-center gap-2">
                <Badge>{RELATION_LABELS[r.relation] ?? r.relation}</Badge>
                <Link href={`/catalogo/${r.title.id}`} className="underline">
                  {r.title.title}
                </Link>
                {r.title.year && <span className="text-muted">({r.title.year})</span>}
                {r.source === 'anilist' && <span className="text-xs text-muted">AniList</span>}
                {manage && (
                  <Button
                    variant="ghost"
                    disabled={busy}
                    aria-label={`Remover relação com ${r.title.title}`}
                    onClick={() =>
                      run(
                        () =>
                          unwrap(
                            api.DELETE('/v1/admin/catalog/titles/{id}/relations/{otherId}', {
                              params: { path: { id: titleId, otherId: r.title.id } },
                            }),
                          ),
                        'Relação removida.',
                      )
                    }
                  >
                    Remover
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {manage && (
          <AddRelation
            exclude={[titleId, ...curation.relations.map((r) => r.title.id)]}
            busy={busy}
            onAdd={(otherTitleId, relation) =>
              run(
                () =>
                  unwrap(
                    api.POST('/v1/admin/catalog/titles/{id}/relations', {
                      ...path,
                      body: { otherTitleId, relation },
                    }),
                  ),
                'Relação adicionada.',
              )
            }
          />
        )}
      </section>

      <section className="mt-6 space-y-2 text-sm" aria-labelledby="franquias">
        <h3 id="franquias" className="font-medium">
          Coleção e franquias
        </h3>
        <p>
          <span className="text-muted">Coleção do TMDB: </span>
          {curation.collection ? (
            <Link href="/colecoes" className="underline">
              {curation.collection.name}
            </Link>
          ) : (
            'nenhuma'
          )}
        </p>
        <p>
          <span className="text-muted">Franquias: </span>
          {curation.franchises.length === 0
            ? 'nenhuma'
            : curation.franchises.map((f, i) => (
                <span key={f.id}>
                  {i > 0 && ', '}
                  <Link href={`/franquias/${f.id}`} className="underline">
                    {f.name}
                  </Link>
                </span>
              ))}
        </p>
      </section>
    </Card>
  );
}

function Attributes({
  curation,
  manage,
  busy,
  onSave,
}: {
  curation: Curation;
  manage: boolean;
  busy: boolean;
  onSave: (isAnime: boolean, format: Format | null) => void;
}) {
  const [isAnime, setIsAnime] = useState(curation.isAnime);
  const [format, setFormat] = useState<string>(curation.format ?? '');
  useEffect(() => {
    setIsAnime(curation.isAnime);
    setFormat(curation.format ?? '');
  }, [curation.isAnime, curation.format]);
  const changed = isAnime !== curation.isAnime || format !== (curation.format ?? '');
  return (
    <section className="mt-4 flex flex-wrap items-end gap-4" aria-label="Anime e formato">
      <Checkbox
        label="É anime"
        checked={isAnime}
        disabled={!manage}
        onChange={(e) => setIsAnime(e.target.checked)}
      />
      <div className="w-64">
        <SelectField
          label="Formato"
          value={format}
          disabled={!manage}
          onChange={(e) => setFormat(e.target.value)}
        >
          <option value="">Não informado</option>
          {(FORMATS_BY_KIND[curation.kind] ?? []).map((f) => (
            <option key={f} value={f}>
              {FORMAT_LABELS[f]}
            </option>
          ))}
        </SelectField>
      </div>
      {manage && (
        <Button
          variant="secondary"
          disabled={busy || !changed}
          onClick={() => onSave(isAnime, (format || null) as Format | null)}
        >
          Salvar anime e formato
        </Button>
      )}
    </section>
  );
}

function TagsEditor({
  curation,
  allTags,
  manage,
  busy,
  onSave,
}: {
  curation: Curation;
  allTags: Tag[];
  manage: boolean;
  busy: boolean;
  onSave: (tagIds: string[]) => void;
}) {
  const editorial = curation.tags.filter((t) => t.source === 'admin').map((t) => t.id);
  const [selected, setSelected] = useState<string[]>(editorial);
  useEffect(() => setSelected(editorial), [curation.tags]);
  const fromAnilist = curation.tags.filter((t) => t.source !== 'admin');
  const changed =
    selected.length !== editorial.length || selected.some((id) => !editorial.includes(id));

  return (
    <section className="mt-6 space-y-2" aria-labelledby="tags">
      <h3 id="tags" className="font-medium">
        Tags
      </h3>
      {allTags.length === 0 ? (
        <p className="text-sm text-muted">
          Nenhuma tag cadastrada.{' '}
          <Link href="/tags" className="underline">
            Criar tags
          </Link>
        </p>
      ) : (
        <fieldset className="flex flex-wrap gap-x-5 gap-y-2" disabled={!manage}>
          <legend className="sr-only">Tags do título</legend>
          {allTags.map((tag) => (
            <Checkbox
              key={tag.id}
              label={`${tag.namePt} (${TAG_KIND_LABELS[tag.kind] ?? tag.kind})`}
              checked={selected.includes(tag.id)}
              onChange={(e) =>
                setSelected((s) =>
                  e.target.checked ? [...s, tag.id] : s.filter((id) => id !== tag.id),
                )
              }
            />
          ))}
        </fieldset>
      )}
      {fromAnilist.length > 0 && (
        <p className="text-xs text-muted">
          Do AniList: {fromAnilist.map((t) => t.name).join(', ')}
        </p>
      )}
      {manage && allTags.length > 0 && (
        <Button variant="secondary" disabled={busy || !changed} onClick={() => onSave(selected)}>
          Salvar tags
        </Button>
      )}
    </section>
  );
}

function AddRelation({
  exclude,
  busy,
  onAdd,
}: {
  exclude: string[];
  busy: boolean;
  onAdd: (otherTitleId: string, relation: Relation) => void;
}) {
  const [relation, setRelation] = useState<Relation>('sequel');
  return (
    <div className="space-y-2 rounded-card border border-border p-3">
      <div className="w-64">
        <SelectField
          label="O título escolhido é"
          value={relation}
          onChange={(e) => setRelation(e.target.value as Relation)}
        >
          {Object.entries(RELATION_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label} deste
            </option>
          ))}
        </SelectField>
      </div>
      <TitlePicker
        label="Buscar título relacionado"
        exclude={exclude}
        onPick={(t) => !busy && onAdd(t.id, relation)}
      />
    </div>
  );
}
