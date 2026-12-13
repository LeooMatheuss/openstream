'use client';

import { Card, SelectField, TextField } from '@openstream/ui';
import { useState } from 'react';
import { useAdmin } from '@/components/admin-context';
import { API_URL } from '@/lib/api';

const thisMonth = () => new Date().toLocaleDateString('sv-SE').slice(0, 7);
const link = 'mt-4 inline-block text-sm font-semibold text-accent-hover hover:underline';

export default function ReportsPage() {
  const admin = useAdmin();
  const [month, setMonth] = useState(thisMonth);
  const [kind, setKind] = useState<'title' | 'channel'>('title');
  const [from, setFrom] = useState(`${thisMonth()}-01`);
  const [to, setTo] = useState(new Date().toLocaleDateString('sv-SE'));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Relatórios</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          Arquivos CSV para planilhas (UTF-8). Textos que começam com =, +, - ou @ recebem um
          apóstrofo para não virarem fórmula. Nenhum relatório traz dados de contas de quem assiste.
        </p>
      </div>
      <Card>
        <h2 className="font-semibold">Reproduções por mês</h2>
        <p className="mt-1 text-sm text-muted">
          Por título ou canal: reproduções, horas assistidas e qualidade. Vem dos totais diários,
          guardados por 25 meses.
        </p>
        <div className="mt-3 flex flex-wrap gap-4">
          <div className="w-44">
            <TextField
              label="Mês"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
          </div>
          <div className="w-44">
            <SelectField
              label="Conteúdo"
              value={kind}
              onChange={(e) => setKind(e.target.value as 'title' | 'channel')}
            >
              <option value="title">Títulos</option>
              <option value="channel">Canais ao vivo</option>
            </SelectField>
          </div>
        </div>
        {month && (
          <a
            className={link}
            href={`${API_URL}/v1/admin/reports/plays.csv?month=${month}&kind=${kind}`}
          >
            Baixar CSV
          </a>
        )}
      </Card>
      <Card>
        <h2 className="font-semibold">Pendências de licenças</h2>
        <p className="mt-1 text-sm text-muted">
          Vencendo em 30 dias, com revisão atrasada, suspensas e em revisão.
        </p>
        <a className={link} href={`${API_URL}/v1/admin/reports/license-pending.csv`}>
          Baixar CSV
        </a>
      </Card>
      <Card>
        <h2 className="font-semibold">Moderação</h2>
        <p className="mt-1 text-sm text-muted">
          Denúncias e pedidos de retirada recebidos no período, com decisão e se o prazo foi
          cumprido.
        </p>
        <div className="mt-3 flex flex-wrap gap-4">
          <div className="w-44">
            <TextField
              label="Desde"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div className="w-44">
            <TextField label="Até" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
        {from && to && (
          <a
            className={link}
            href={`${API_URL}/v1/admin/reports/moderation.csv?from=${from}&to=${to}`}
          >
            Baixar CSV
          </a>
        )}
      </Card>
      {admin.can('audit.read') && (
        <Card>
          <h2 className="font-semibold">Auditoria</h2>
          <p className="mt-1 text-sm text-muted">
            Filtre por período e exporte na página de auditoria.
          </p>
          <a className={link} href="/auditoria">
            Abrir auditoria
          </a>
        </Card>
      )}
    </div>
  );
}
