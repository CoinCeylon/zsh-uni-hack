import { Activity, ArrowRight, BellRing, Crosshair, Radio, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { Warning, WorkspaceSummary } from '../lib/contracts';
import { Badge, Empty, Panel, TextAction, dateTime } from './ui';

type Props = {
  data: WorkspaceSummary;
  open: (view: string) => void;
  admin: boolean;
};

export function WarningTable({ data, open }: { data: Warning[]; open: Props['open'] }) {
  if (!data.length) return <Empty text="No warnings match these filters." />;
  return <div className="table-wrap"><table>
    <thead><tr><th>Warning</th><th>Severity</th><th>Sector</th><th>Confidence</th><th>Issued</th><th><span className="sr-only">Open</span></th></tr></thead>
    <tbody>{data.map((warning) => <tr key={warning.id}>
      <td><button className="table-link" onClick={() => open('warning/' + warning.id)}><span className={'table-icon ' + warning.severity}><TriangleAlert size={16} /></span>{warning.title}</button></td>
      <td><Badge value={warning.severity} /></td><td>{warning.sector}</td><td><Badge value={warning.confidence} /></td>
      <td className="nowrap">{dateTime(warning.issuedAt)}</td>
      <td><button className="icon-button" aria-label={'Open ' + warning.title} onClick={() => open('warning/' + warning.id)}><ArrowRight size={16} /></button></td>
    </tr>)}</tbody>
  </table></div>;
}

function ThreatVolume({ volume }: { volume: WorkspaceSummary['volume'] }) {
  const maximum = Math.max(4, ...volume.map((point) => point.high + point.other));
  const divisions = Array.from({ length: 5 }, (_, index) => (4 - index) * maximum / 4);
  return <div className="chart" aria-label="Seven days of warning activity">
    <div className="chart-inside">
      <div className="chart-scale">{divisions.map((value) => <span key={value}>{Number(value.toFixed(1))}</span>)}</div>
      <div className="chart-grid" aria-hidden="true">{divisions.map((value) => <i key={value} />)}</div>
      <div className="chart-columns">{volume.map((point, index) => <div className="chart-day" key={index} aria-label={point.day + ': ' + point.high + ' high or critical, ' + point.other + ' other'}>
        <div className="chart-bars">
          <i style={{ height: (point.other / maximum * 100) + '%' }} />
          <i style={{ height: (point.high / maximum * 100) + '%' }} />
        </div>
        <span>{point.day}</span>
      </div>)}</div>
    </div>
    <div className="legend"><span><i /> High and critical</span><span><i /> Other warnings</span></div>
  </div>;
}

export function Dashboard({ data, open, admin }: Props) {
  const featured = data.campaigns[0];
  const stats = [
    { icon: BellRing, value: data.counts.warnings, title: 'Open warnings', note: 'Within your access scope', color: 'blue' },
    { icon: TriangleAlert, value: data.counts.critical, title: 'Critical warnings', note: 'Priority review', color: 'red' },
    { icon: Crosshair, value: data.counts.campaigns, title: 'Linked campaigns', note: 'With investigation context', color: 'teal' },
    { icon: ShieldCheck, value: data.counts.verified, title: 'Verified warnings', note: 'Midnight outcome available', color: 'purple' },
  ];
  return <>
    <header className="page-header"><div><h1>Threat overview</h1><p>Monitor warnings, investigate campaigns, and share threat intelligence.</p></div><span className="status-pill"><Radio size={15} /> {admin ? 'Consortium scope' : 'Sector monitoring'}</span></header>
    {featured && <section className="hero">
      <div className="radar" aria-hidden="true"><i /><i /><i /><i /><b /><b /><b /><b /><b /><b /></div>
      <div className="hero-content"><span className="hero-label"><span /> Campaign in focus</span><h2>{featured.name}</h2>
        <p>{featured.summary}</p><button className="hero-button" onClick={() => open('campaign/' + featured.id)}>Investigate campaign <ArrowRight size={16} /></button></div>
    </section>}
    <div className="stats">{stats.map(({ icon: Icon, title, value, note, color }) => <article className="stat" key={title}>
      <span className={'stat-icon ' + color}><Icon size={19} /></span><div><h2>{title}</h2><strong>{value}</strong><p>{note}</p></div>
    </article>)}</div>
    <div className="dashboard-grid">
      <Panel title="Warning activity" description="Volume by severity over the past 7 days" action={<span className="window-pill">Last 7 days</span>}>
        <ThreatVolume volume={data.volume} />
      </Panel>
      <Panel title="Campaign watch" description="Campaigns linked to your intelligence" action={<span className="small-panel-icon"><Activity size={17} /></span>}>
        {data.campaigns.length ? <div className="campaign-watch">{data.campaigns.slice(0, 4).map((campaign) => <button key={campaign.id} onClick={() => open('campaign/' + campaign.id)}>
          <span className="campaign-marker"><Crosshair size={18} /></span><span><strong>{campaign.name}</strong><small>{campaign.sector} · {campaign.indicators.length} indicators</small></span><ArrowRight size={16} />
        </button>)}</div> : <Empty text="No authorized campaigns are available." />}
      </Panel>
    </div>
    <Panel title={admin ? 'Created warnings' : 'Recent warnings'} description="Latest warning records in your workspace" action={<TextAction onClick={() => open('warnings')}>View all warnings</TextAction>}>
      <WarningTable data={data.warnings.slice(0, 5)} open={open} />
    </Panel>
  </>;
}
