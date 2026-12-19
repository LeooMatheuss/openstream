'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { Alert, Button, Card, Spinner, TextField } from '@openstream/ui';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAdmin } from '@/components/admin-context';
import { TitlePicker } from '@/components/title-picker';
import { API_URL, api, errorMessage, formatDate } from '@/lib/api';

type Overview = Schemas['RecommendationsOverviewDto'];
type Weights = Schemas['RecommendationWeightsDto'];

/** Nomes das fileiras da home (origem das reproduções). */
const ORIGINS: Record<string, string> = {
  recommended: 'Recomendados para você',
  'new-for-you': 'Novidades para você',
  'because-watched': 'Porque você assistiu…',
  continue: 'Continuar assistindo',
  'my-list': 'Minha lista',
  'open-stream': 'Assista no Open Stream',
  trending: 'Em alta',
  most_watched: 'Mais assistidos',
  new: 'Lançamentos',
  free: 'Grátis para assistir',
  anime_season: 'Animes da temporada',
};
const originName = (origin: string | null | undefined) =>
  !origin
    ? 'Fora da home (busca, navegação, link direto)'
    : (ORIGINS[origin] ??
      (origin.startsWith('provider-')
        ? `Fileira de provedor (${origin.slice(9)})`
        : origin.startsWith('country-')
          ? `Fileira de país (${origin.slice(8).toUpperCase()})`
          : origin.startsWith('year-')
            ? `Fileira de ano (${origin.slice(5)})`
            : origin));

const SIGNALS: [keyof Weights['signals'], string][] = [
  ['loved', 'Amei'],
  ['liked', 'Gostei'],
  ['disliked', 'Não gostei'],
  ['listed', 'Na minha lista'],
  ['completed', 'Assistido até o fim'],
  ['started', 'Começado'],
  ['viewed', 'Página aberta*'],
  ['trailer', 'Trailer aberto*'],
  ['searchClick', 'Resultado de busca aberto*'],
];
const FEATURES: [keyof Weights['features'], string][] = [
  ['genre', 'Gênero'],
  ['person', 'Pessoa (elenco principal, direção, criação)'],
  ['studio', 'Estúdio de animação'],
  ['tag', 'Tag'],
  ['franchise', 'Franquia'],
  ['collection', 'Coleção'],
  ['language', 'Idioma original'],
  ['anime', 'Ambos anime'],
];

export default function RecommendationsPage() {
  const admin = useAdmin();
  const canManage = admin.can('recommendations.manage');
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await unwrap(api.GET('/v1/admin/recommendations')));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (error && !data) return <Alert tone="error">{error}</Alert>;
  if (!data) return <Spinner />;

  const { profiles, coverage } = data;
  async function refresh() {
    setError(null);
    try {
      await unwrap(api.POST('/v1/admin/recommendations/refresh'));
      setNotice('Recálculo agendado: o worker refaz as recomendações dos perfis ativos.');
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Recomendações</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          Calculadas por perfil a partir de avaliações, lista, o que foi assistido e, só com
          consentimento do perfil, a navegação. O worker recalcula cerca de um minuto depois de um
          sinal novo e toda noite (ADR 0040). Este painel mostra só totais: as recomendações de um
          perfil específico não são visíveis aqui.
        </p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}

      <Card>
        <h2 className="font-semibold">Situação</h2>
        <dl className="mt-3 grid grid-cols-2 gap-4 text-sm sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Perfis" value={profiles.total} />
          <Stat label="Com recomendações" value={profiles.withRecommendations} />
          <Stat label="Aguardando recálculo" value={profiles.stale} />
          <Stat label="Com consentimento de navegação" value={profiles.consenting} />
          <Stat
            label="Títulos recomendados"
            value={`${coverage.recommendedTitles} de ${coverage.publishedTitles}`}
          />
          <Stat label="Último cálculo" value={formatDate(profiles.lastComputedAt) || '—'} />
        </dl>
        {canManage && (
          <Button className="mt-4" variant="secondary" onClick={refresh}>
            Recalcular agora
          </Button>
        )}
      </Card>

      <Card>
        <h2 className="font-semibold">De onde começam as reproduções</h2>
        <p className="mt-1 text-sm text-muted">
          Últimos {data.originDays} dias, pela fileira da home em que o título foi aberto. Só
          totais; não se registra o que foi mostrado a cada perfil.
        </p>
        {data.origins.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Nenhuma reprodução no período.</p>
        ) : (
          <table className="mt-3 w-full text-sm">
            <thead className="text-left text-muted">
              <tr>
                <th className="py-1 font-medium">Origem</th>
                <th className="py-1 text-right font-medium">Reproduções</th>
                <th className="py-1 text-right font-medium">Perfis</th>
              </tr>
            </thead>
            <tbody>
              {data.origins.map((o) => (
                <tr key={o.origin ?? '-'} className="border-t border-border">
                  <td className="py-1.5">{originName(o.origin)}</td>
                  <td className="py-1.5 text-right tabular-nums">{o.plays}</td>
                  <td className="py-1.5 text-right tabular-nums">{o.profiles}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <WeightsForm
        key={JSON.stringify(data.weights)}
        weights={data.weights}
        defaults={data.defaults}
        canManage={canManage}
        onSaved={async () => {
          setNotice('Pesos gravados. O recálculo de todos os perfis foi agendado.');
          await load();
        }}
      />

      <Exclusions data={data} canManage={canManage} onChange={load} />

      {canManage && (
        <Card>
          <h2 className="font-semibold">Dados para treino</h2>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            Interações em JSON Lines (avaliações, lista, reprodução, navegação e “não me interessa”)
            para treinar um modelo no futuro. Só perfis que consentiram, nunca infantis; cada perfil
            vira um código que muda a cada exportação; datas só pela semana; só títulos com 5 perfis
            ou mais. Nada da conta sai. Cada exportação fica na auditoria.
          </p>
          <a
            className="mt-4 inline-block text-sm font-semibold text-accent-hover hover:underline"
            href={`${API_URL}/v1/admin/recommendations/training-data.jsonl`}
          >
            Baixar dados de treino (.jsonl)
          </a>
        </Card>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function WeightsForm({
  weights,
  defaults,
  canManage,
  onSaved,
}: {
  weights: Weights;
  defaults: Weights;
  canManage: boolean;
  onSaved: () => Promise<void>;
}) {
  const [draft, setDraft] = useState<Weights>(weights);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = JSON.stringify(draft) !== JSON.stringify(weights);

  const num = (value: string) => (value === '' ? Number.NaN : Number(value));
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await unwrap(api.PUT('/v1/admin/recommendations/weights', { body: draft }));
      await onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <form onSubmit={save} className="space-y-4">
        <div>
          <h2 className="font-semibold">Pesos</h2>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            Sinais de −10 a 10 (negativo afasta títulos parecidos); características de 0 a 5. Os
            marcados com * só valem para perfis que consentiram. Ao gravar, todos os perfis ativos
            são recalculados.
          </p>
        </div>
        <fieldset disabled={!canManage} className="space-y-4">
          <legend className="sr-only">Pesos das recomendações</legend>
          <div>
            <h3 className="text-sm font-medium">Sinais do perfil</h3>
            <div className="mt-2 grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {SIGNALS.map(([key, label]) => (
                <TextField
                  key={key}
                  label={label}
                  type="number"
                  step="0.1"
                  min={-10}
                  max={10}
                  value={Number.isNaN(draft.signals[key]) ? '' : draft.signals[key]}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      signals: { ...d.signals, [key]: num(e.target.value) },
                    }))
                  }
                />
              ))}
            </div>
          </div>
          <div>
            <h3 className="text-sm font-medium">Características em comum</h3>
            <div className="mt-2 grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {FEATURES.map(([key, label]) => (
                <TextField
                  key={key}
                  label={label}
                  type="number"
                  step="0.1"
                  min={0}
                  max={5}
                  value={Number.isNaN(draft.features[key]) ? '' : draft.features[key]}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      features: { ...d.features, [key]: num(e.target.value) },
                    }))
                  }
                />
              ))}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <TextField
              label="Meia-vida dos sinais (dias)"
              type="number"
              min={7}
              max={730}
              value={Number.isNaN(draft.halfLifeDays) ? '' : draft.halfLifeDays}
              onChange={(e) => setDraft((d) => ({ ...d, halfLifeDays: num(e.target.value) }))}
            />
            <TextField
              label="Bônus de novidade (0 a 1)"
              type="number"
              step="0.05"
              min={0}
              max={1}
              value={Number.isNaN(draft.noveltyBoost) ? '' : draft.noveltyBoost}
              onChange={(e) => setDraft((d) => ({ ...d, noveltyBoost: num(e.target.value) }))}
            />
            <TextField
              label="Novidade por até (dias)"
              type="number"
              min={7}
              max={365}
              value={Number.isNaN(draft.noveltyDays) ? '' : draft.noveltyDays}
              onChange={(e) => setDraft((d) => ({ ...d, noveltyDays: num(e.target.value) }))}
            />
            <TextField
              label="Máximo do mesmo grupo por fileira"
              type="number"
              min={1}
              max={20}
              value={Number.isNaN(draft.maxPerGroup) ? '' : draft.maxPerGroup}
              onChange={(e) => setDraft((d) => ({ ...d, maxPerGroup: num(e.target.value) }))}
            />
          </div>
        </fieldset>
        {error && <Alert tone="error">{error}</Alert>}
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy} disabled={!changed}>
              Gravar pesos
            </Button>
            <Button
              variant="ghost"
              disabled={JSON.stringify(draft) === JSON.stringify(defaults)}
              onClick={() => setDraft(defaults)}
            >
              Voltar ao padrão
            </Button>
          </div>
        )}
      </form>
    </Card>
  );
}

function Exclusions({
  data,
  canManage,
  onChange,
}: {
  data: Overview;
  canManage: boolean;
  onChange: () => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function run(call: () => Promise<{ response: Response; error?: unknown }>) {
    setError(null);
    try {
      await unwrap(call() as Promise<{ data?: unknown; error?: unknown; response: Response }>);
      await onChange();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <Card>
      <h2 className="font-semibold">Títulos fora das recomendações</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted">
        Não aparecem nas fileiras personalizadas de nenhum perfil (continuam no catálogo e na
        busca). Saem na hora, sem esperar o recálculo.
      </p>
      {error && (
        <div className="mt-3">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
      {data.exclusions.length === 0 ? (
        <p className="mt-3 text-sm text-muted">Nenhum título excluído.</p>
      ) : (
        <ul className="mt-3 divide-y divide-border text-sm">
          {data.exclusions.map((x) => (
            <li key={x.titleId} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <span className="font-medium">{x.title}</span>
                {x.year ? ` (${x.year})` : ''}
                <span className="block text-xs text-muted">
                  {[x.reason, x.createdBy, formatDate(x.createdAt)].filter(Boolean).join(' · ')}
                </span>
              </span>
              {canManage && (
                <Button
                  variant="ghost"
                  onClick={() =>
                    run(() =>
                      api.DELETE('/v1/admin/recommendations/exclusions/{titleId}', {
                        params: { path: { titleId: x.titleId } },
                      }),
                    )
                  }
                >
                  Voltar a recomendar
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <div className="mt-4 space-y-2">
          <div className="w-80 max-w-full">
            <TextField
              label="Motivo (opcional)"
              value={reason}
              maxLength={300}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <TitlePicker
            label="Excluir título das recomendações"
            exclude={data.exclusions.map((x) => x.titleId)}
            onPick={(t) =>
              run(async () => {
                const result = await api.PUT('/v1/admin/recommendations/exclusions/{titleId}', {
                  params: { path: { titleId: t.id } },
                  body: reason.trim() ? { reason: reason.trim() } : {},
                });
                setReason('');
                return result;
              })
            }
          />
        </div>
      )}
    </Card>
  );
}
