import { ArrowRight, Plus } from 'lucide-react';
import type { Warning, WorkspaceSummary } from '../lib/contracts';
import { Badge, Empty, Panel, TextAction, dateTime } from './ui';

type Props = {
  data: WorkspaceSummary;
  open: (view: string) => void;
  admin: boolean;
};

export function WarningFeed({ data, open }: { data: Warning[]; open: Props['open'] }) {
  return <ul className="warning-ledger" aria-label="Warnings">
    {data.map((warning) => <li key={warning.id}>
      <button type="button" className="warning-record" onClick={() => open('warning/' + warning.id)}>
        <span className="warning-record-title">
          <strong>{warning.title}</strong>
          <small><span>{warning.sector}</span><span>{dateTime(warning.issuedAt)}</span></small>
        </span>
        <span className="warning-record-status">
          <Badge value={warning.severity} />
          <span className="warning-confidence"><Badge value={warning.confidence} /></span>
        </span>
        <ArrowRight size={17} aria-hidden="true" />
      </button>
    </li>)}
  </ul>;
}

function ThreatVolume({ volume }: { volume: WorkspaceSummary['volume'] }) {
  const largestBar = Math.max(1, ...volume.flatMap(({ high, other }) => [high, other]));
  const step = Math.ceil(largestBar / 4);
  const maximum = step * 4;
  const divisions = Array.from({ length: 5 }, (_, index) => (4 - index) * step);
  return <div className="chart" aria-label="Seven days of warning activity">
    <div className="chart-inside">
      <div className="chart-scale">{divisions.map((value) => <span key={value}>{value}</span>)}</div>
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
  const priority = data.warnings.find((warning) => warning.severity === 'critical')
    ?? data.warnings.find((warning) => warning.severity === 'high')
    ?? data.warnings[0];
  const otherWarnings = data.warnings.filter((warning) => warning.id !== priority?.id).slice(0, 4);
  const stats = [
    { value: data.counts.warnings, title: 'Open warnings' },
    { value: data.counts.critical, title: 'Critical warnings' },
    { value: data.counts.campaigns, title: 'Linked campaigns' },
    { value: data.counts.verified, title: 'Verified warnings' },
  ];
  const totals = <dl className="stats" aria-label="Threat summary">
    {stats.map(({ value, title }) => <div className="stat" key={title}>
      <dt>{title}</dt><dd>{value}</dd>
    </div>)}
  </dl>;
  return <div className={admin ? 'admin-overview' : undefined}>
    <header className="page-header workspace-heading dashboard-heading">
      <div>
        <h1>{admin ? 'Consortium overview' : 'Threat overview'}</h1>
        <p>{admin ? 'Monitor activity across the consortium.' : 'Review warnings and investigate threats within your sector.'}</p>
      </div>
      {admin
        ? <button className="secondary-button" onClick={() => open('warnings')}>View published warnings <ArrowRight size={16} /></button>
        : <button className="primary-button" onClick={() => open('log')}><Plus size={17} /> Log event</button>}
    </header>
    {admin && totals}
    <div className="overview-feature">
      <section className="warning-brief" aria-labelledby="priority-warning">
        {priority ? <>
          <div className="brief-meta"><span>Priority warning</span><Badge value={priority.severity} /></div>
          <h2 id="priority-warning">{priority.title}</h2>
          <p>{priority.summary}</p>
          <div className="brief-footer">
            <small>{priority.sector} · {dateTime(priority.issuedAt)}</small>
            <button type="button" className="primary-button" onClick={() => open('warning/' + priority.id)}>Open warning <ArrowRight size={16} /></button>
          </div>
        </> : <>
          <h2 id="priority-warning">No open warnings</h2>
          <p>New warnings for your workspace will appear here.</p>
        </>}
      </section>
      <Panel title="Warning activity" description="Warnings issued in the past seven days">
        <ThreatVolume volume={data.volume} />
      </Panel>
    </div>
    {!admin && totals}
    <div className="dashboard-grid">
      <Panel title="Recent warnings" action={<TextAction onClick={() => open('warnings')}>View all warnings</TextAction>}>
        {otherWarnings.length ? <ul className="warning-queue">
          {otherWarnings.map((warning) => <li key={warning.id}>
            <button type="button" onClick={() => open('warning/' + warning.id)}>
              <span className="queue-record"><strong>{warning.title}</strong><small>{warning.sector} · {dateTime(warning.issuedAt)}</small></span>
              <Badge value={warning.severity} />
              <ArrowRight className="queue-arrow" size={16} aria-hidden="true" />
            </button>
          </li>)}
        </ul> : <Empty text={priority ? 'No other warnings to review.' : 'No warnings in this workspace yet.'} />}
      </Panel>
      <Panel title="Campaigns">
        {data.campaigns.length ? <div className="campaign-watch">{data.campaigns.slice(0, 4).map((campaign) => <button type="button" key={campaign.id} onClick={() => open('campaign/' + campaign.id)}>
          <span><strong>{campaign.name}</strong><small>{campaign.sector} · {campaign.indicators.length} indicators</small></span><ArrowRight size={16} aria-hidden="true" />
        </button>)}</div> : <Empty text="No authorized campaigns are available." />}
      </Panel>
    </div>
  </div>;
}
