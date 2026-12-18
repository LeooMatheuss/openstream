'use client';

import { unwrap, type Schemas } from '@openstream/api-client';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { api } from '@/lib/api';
import { ANIME_FORMATS, type BrowseFilters } from '@/lib/browse';
import { useGenreName } from '@/lib/genres';
import { useCatalog } from '@/lib/use-catalog';

export interface FilterOptions {
  kind?: boolean;
  genre?: boolean;
  format?: boolean;
  animeSeason?: boolean;
}

const select = 'rounded-lg border border-border bg-surface px-3 py-2 text-sm';

/**
 * Filtros da navegação (Fase 13): tipo, gênero, serviço, grátis, país de origem, idioma original,
 * anos, formato, temporada de anime e ordem. Países e idiomas mostram só os que têm títulos.
 */
export function BrowseFilterBar({
  value,
  onChange,
  show = {},
  facets,
  defaultSortLabel,
}: {
  value: BrowseFilters;
  onChange: (next: Partial<BrowseFilters>) => void;
  show?: FilterOptions;
  facets?: Schemas['SearchFacetsDto'] | undefined;
  defaultSortLabel: string;
}) {
  const t = useTranslations('browse');
  const ts = useTranslations('search');
  const tt = useTranslations('title');
  const locale = useLocale();
  const genreName = useGenreName();
  const options = useCatalog(
    () => Promise.all([unwrap(api.GET('/v1/genres')), unwrap(api.GET('/v1/watch-providers'))]),
    [],
  );
  const [genres, providers] = options.status === 'ready' ? options.data : [[], []];
  const names = useMemo(() => {
    const safe = (type: 'region' | 'language') => {
      try {
        return new Intl.DisplayNames([locale], { type });
      } catch {
        return null;
      }
    };
    return { region: safe('region'), language: safe('language') };
  }, [locale]);
  const countryName = (code: string) => names.region?.of(code) ?? code;
  const languageName = (code: string) => names.language?.of(code) ?? code;

  // A opção escolhida continua na lista mesmo sem títulos nos outros filtros.
  const withCurrent = (list: { value: string; count: number }[] | undefined, current: string) =>
    current && !list?.some((f) => f.value === current)
      ? [{ value: current, count: 0 }, ...(list ?? [])]
      : (list ?? []);
  const countries = withCurrent(facets?.originCountries, value.originCountry);
  const languages = withCurrent(facets?.originalLanguages, value.originalLanguage);
  const thisYear = new Date().getFullYear();

  const yearInput = (key: 'yearFrom' | 'yearTo', label: string) => (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-muted">{label}</span>
      <input
        type="number"
        inputMode="numeric"
        min={1900}
        max={thisYear + 2}
        defaultValue={value[key]}
        key={`${key}:${value[key]}`}
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (v === value[key]) return;
          if (v === '' || /^\d{4}$/.test(v)) onChange({ [key]: v });
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
        className="w-24 rounded-lg border border-border bg-surface px-3 py-2"
      />
    </label>
  );

  return (
    <fieldset className="flex flex-wrap items-center gap-3">
      <legend className="sr-only">{ts('filters')}</legend>
      {show.kind && (
        <label className="sr-only" htmlFor="filtro-tipo">
          {ts('kind')}
        </label>
      )}
      {show.kind && (
        <select
          id="filtro-tipo"
          className={select}
          value={value.kind}
          onChange={(e) => onChange({ kind: e.target.value as BrowseFilters['kind'] })}
        >
          <option value="">{ts('allKinds')}</option>
          <option value="movie">{ts('movies')}</option>
          <option value="series">{ts('series')}</option>
        </select>
      )}
      {show.genre && (
        <>
          <label className="sr-only" htmlFor="filtro-genero">
            {ts('genre')}
          </label>
          <select
            id="filtro-genero"
            className={select}
            value={value.genreId}
            onChange={(e) => onChange({ genreId: e.target.value })}
          >
            <option value="">{ts('allGenres')}</option>
            {genres.map((g) => (
              <option key={g.id} value={String(g.id)}>
                {genreName(g.id, g.name)}
              </option>
            ))}
          </select>
        </>
      )}
      {show.format && (
        <>
          <label className="sr-only" htmlFor="filtro-formato">
            {t('format')}
          </label>
          <select
            id="filtro-formato"
            className={select}
            value={value.format}
            onChange={(e) => onChange({ format: e.target.value })}
          >
            <option value="">{t('allFormats')}</option>
            {ANIME_FORMATS.map((f) => (
              <option key={f} value={f}>
                {tt(`formats.${f}`)}
              </option>
            ))}
          </select>
        </>
      )}
      {show.animeSeason && (
        <>
          <label className="sr-only" htmlFor="filtro-temporada">
            {t('animeSeason')}
          </label>
          <select
            id="filtro-temporada"
            className={select}
            value={value.animeSeason}
            onChange={(e) => onChange({ animeSeason: e.target.value })}
          >
            <option value="">{t('allSeasons')}</option>
            {withCurrent(facets?.animeSeasons, value.animeSeason).map((s) => {
              const [year, season] = s.value.split('-');
              return (
                <option key={s.value} value={s.value}>
                  {tt('animeSeason', { season: tt(`animeSeasons.${season}`), year: Number(year) })}
                </option>
              );
            })}
          </select>
        </>
      )}
      <label className="sr-only" htmlFor="filtro-servico">
        {ts('provider')}
      </label>
      <select
        id="filtro-servico"
        className={select}
        value={value.providerId}
        onChange={(e) => onChange({ providerId: e.target.value })}
      >
        <option value="">{ts('allProviders')}</option>
        {providers.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <label className="sr-only" htmlFor="filtro-pais">
        {t('country')}
      </label>
      <select
        id="filtro-pais"
        className={select}
        value={value.originCountry}
        onChange={(e) => onChange({ originCountry: e.target.value })}
      >
        <option value="">{t('allCountries')}</option>
        {countries.map((c) => (
          <option key={c.value} value={c.value}>
            {countryName(c.value)}
          </option>
        ))}
      </select>
      <label className="sr-only" htmlFor="filtro-idioma">
        {t('language')}
      </label>
      <select
        id="filtro-idioma"
        className={select}
        value={value.originalLanguage}
        onChange={(e) => onChange({ originalLanguage: e.target.value })}
      >
        <option value="">{t('allLanguages')}</option>
        {languages.map((l) => (
          <option key={l.value} value={l.value}>
            {languageName(l.value)}
          </option>
        ))}
      </select>
      {yearInput('yearFrom', t('yearFrom'))}
      {yearInput('yearTo', t('yearTo'))}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={value.free}
          onChange={(e) => onChange({ free: e.target.checked })}
        />
        {ts('freeOnly')}
      </label>
      <label className="sr-only" htmlFor="filtro-ordem">
        {t('sort')}
      </label>
      <select
        id="filtro-ordem"
        className={select}
        value={value.sort}
        onChange={(e) => onChange({ sort: e.target.value as BrowseFilters['sort'] })}
      >
        <option value="">{defaultSortLabel}</option>
        <option value="popularity">{t('sorts.popularity')}</option>
        <option value="newest">{t('sorts.newest')}</option>
        <option value="oldest">{t('sorts.oldest')}</option>
      </select>
    </fieldset>
  );
}
