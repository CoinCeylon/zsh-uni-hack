'use client';
import { ArrowLeft, ArrowUpRight, Check, Circle, Search } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { api, message, trackingOptions } from '../lib/api';
import { stages, type Activity, type Campaign, type Indicator, type Receipt, type Submission, type Warning } from '../lib/contracts';
import { WarningFeed } from './dashboard';
import { CampaignGraph } from './campaign-graph';
import { Badge, Empty, ErrorNotice, Filter, Loading, Panel, TableRegion, TextAction, dateTime, label } from './ui';

type Open = (view: string) => void;

export function useResource<T>(path: string | undefined, token?: string, interval?: number, shouldPoll?: (data: T) => boolean) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let continuePolling = true;
    const refresh = async () => {
      try {
        const result = await api<T>(path, { ...trackingOptions(token), signal: controller.signal });
        if (!controller.signal.aborted) {
          setData(result);
          setError('');
          continuePolling = shouldPoll?.(result) ?? true;
        }
      } catch (cause) {
        if (!controller.signal.aborted) setError(message(cause));
      } finally {
        if (interval && continuePolling && !controller.signal.aborted) timer = setTimeout(refresh, interval);
      }
    };
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [path, token, interval, shouldPoll]);
  return { data, error };
}

function ResourceState({ data, error, children }: { data: unknown; error: string; children: ReactNode }) {
  return <>{error && <ErrorNotice text={error} />}{data ? children : !error && <Loading />}</>;
}
function Back({ open, to, text }: { open: Open; to: string; text: string }) {
  return <button type="button" className="back-link" onClick={() => open(to)}><ArrowLeft size={16} />{text}</button>;
}

export function WarningsView({ open, admin }: { open: Open; admin: boolean }) {
  const { data, error } = useResource<Warning[]>('warnings', undefined, 3000);
  const [severity, setSeverity] = useState('');
  const [sector, setSector] = useState('');
  const [confidence, setConfidence] = useState('');
  const [query, setQuery] = useState('');
  const sectors = [...new Set(data?.map((warning) => warning.sector))];
  const search = query.trim().toLowerCase();
  const filtered = data?.filter((warning) => (!severity || warning.severity === severity) &&
    (!sector || warning.sector === sector) && (!confidence || warning.confidence === confidence) &&
    warning.title.toLowerCase().includes(search));
  const hasWarnings = Boolean(data?.length);

  function clearFilters() {
    setQuery('');
    setSeverity('');
    setSector('');
    setConfidence('');
  }

  return <>
    <header className="page-header workspace-heading warning-page-heading">
      <div><h1>{admin ? 'Published warnings' : 'Warnings'}</h1><p>Review campaign warnings and recommended mitigations.</p></div>
    </header>
    <section className="warning-inbox" aria-label="Warning feed">
      <div className="warning-filters" aria-label="Search and filter warnings" role="group">
        <label className="search-field warning-search"><Search size={18} aria-hidden="true" />
          <input type="search" aria-label="Search warnings" placeholder="Search by warning title" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <Filter name="Sector" allLabel="Any sector" value={sector} onChange={setSector} options={sectors} />
        <Filter name="Confidence" allLabel="Any confidence" value={confidence} onChange={setConfidence} options={['unverified', 'corroborated', 'validated']} />
      </div>
      <div className="warning-feed-bar">
        <div className="warning-severity" role="group" aria-label="Warning severity">
          {['', 'critical', 'high', 'medium', 'low'].map((option) =>
            <button key={option} type="button" aria-pressed={severity === option} onClick={() => setSeverity(option)}>
              {option ? label(option) : 'All severities'}
            </button>)}
        </div>
        <p role="status" className={filtered?.length ? 'warning-count' : 'sr-only'}>{filtered && `${filtered.length} ${filtered.length === 1 ? 'warning' : 'warnings'}`}</p>
      </div>
      <ResourceState data={data} error={error}>
        {filtered?.length ? <WarningFeed data={filtered} open={open} /> :
          <div className="workspace-empty">
            <h2>{hasWarnings ? 'No warnings match your filters' : 'No warnings yet'}</h2>
            {hasWarnings
              ? <button type="button" className="text-action" onClick={clearFilters}>Clear filters</button>
              : <p>{admin ? 'Warnings will appear here when they’re published.' : 'Published warnings for your organization will appear here.'}</p>}
          </div>}
      </ResourceState>
    </section>
  </>;
}

function Verification({ verified, receiptId, open }: { verified?: boolean; receiptId?: string; open: Open }) {
  return <Panel title="Verification" className="detail-panel verification-panel">
    <div className="panel-copy">
      <dl className="details"><dt>Midnight proof</dt><dd>{verified === undefined ? 'Unavailable' : verified ? 'Verified by service' : 'Verification failed'}</dd>
        <dt>Cardano receipt</dt><dd>{receiptId ? 'Receipt available' : 'Unavailable'}</dd></dl>
      {receiptId && <TextAction onClick={() => open('receipt/' + receiptId)}>Inspect receipt</TextAction>}
    </div>
  </Panel>;
}

export function WarningDetail({ id, open }: { id: string; open: Open }) {
  const { data, error } = useResource<Warning>('warnings/' + encodeURIComponent(id));
  return <>
    <Back open={open} to="warnings" text="Back to warnings" />
    <ResourceState data={data} error={error}>{data && <>
      <header className="case-heading">
        <div className="case-heading-top"><h1>{data.title}</h1><div className="badge-set"><Badge value={data.severity} /><Badge value={data.confidence} /></div></div>
        <p className="case-summary">{data.summary}</p>
        <dl className="case-meta">
          <div><dt>Sector</dt><dd>{data.sector}</dd></div>
          <div><dt>Issued</dt><dd>{dateTime(data.issuedAt)}</dd></div>
          {data.expiresAt && <div><dt>Expires</dt><dd>{dateTime(data.expiresAt)}</dd></div>}
        </dl>
      </header>
      <div className="detail-columns">
        <Panel title="Recommended mitigations" className="detail-panel">
          <div className="panel-copy">
            {data.mitigations.length ? <ul className="mitigation-list">{data.mitigations.map((item) => <li key={item}>{item}</li>)}</ul> : <p>No mitigations are available yet.</p>}
            <TextAction onClick={() => open('campaign/' + data.campaignId)}>Investigate linked campaign</TextAction>
          </div>
        </Panel>
        <Verification verified={data.proofVerified} receiptId={data.receiptId} open={open} />
      </div>
    </>}</ResourceState>
  </>;
}

function CampaignVerification({ campaign }: { campaign: Campaign }) {
  const transactions = campaign.transactions?.filter(({ txHash }) => /^[a-f\d]{64}$/i.test(txHash)) ?? [];
  return <Panel title="Campaign verification" className="detail-panel verification-panel">
    <div className="panel-copy">
      <dl className="details">
        <dt>Midnight proof</dt><dd>{campaign.zkVerified === undefined ? 'Unavailable' : campaign.zkVerified ? 'Verified by service' : 'Verification failed'}</dd>
      </dl>
      <h3>Cardano Preprod transactions</h3>
      {transactions.length ? <ul className="transaction-list">{transactions.map(({ txHash, demo }) => <li key={txHash}>
        <a className="text-action" href={'https://preprod.cardanoscan.io/transaction/' + txHash} target="_blank" rel="noopener noreferrer">
          <code>{txHash}</code><ArrowUpRight size={15} />
        </a>
        {demo && <small className="small-muted">Simulated transaction · may be absent from Cardanoscan</small>}
      </li>)}</ul> : <p>No transaction reference is available.</p>}
    </div>
  </Panel>;
}

export function CampaignDetail({ id, open, token }: { id: string; open: Open; token?: string }) {
  const { data, error } = useResource<Campaign>('campaigns/' + encodeURIComponent(id), token);
  const generatedName = data && data.name.toLowerCase() === `${data.category}-${data.id}`.toLowerCase();
  return <>
    <Back open={open} to="dashboard" text="Back to overview" />
    <ResourceState data={data} error={error}>{data && <>
      <header className="case-heading">
        <div className="case-heading-top"><h1>{generatedName ? label(data.category) + ' campaign' : label(data.name)}</h1><Badge value={data.confidence} /></div>
        <p className="case-summary">{data.summary}</p>
        <dl className="case-meta">
          <div><dt>Campaign ID</dt><dd><code>{data.id.toUpperCase()}</code></dd></div>
          <div><dt>Category</dt><dd>{label(data.category)}</dd></div>
          <div><dt>Sector</dt><dd>{data.sector}</dd></div>
          <div><dt>First observed</dt><dd>{dateTime(data.firstSeen)}</dd></div>
          <div><dt>Last observed</dt><dd>{dateTime(data.lastSeen)}</dd></div>
          <div><dt>Confidence score</dt><dd>{Math.round(data.score * 100)}%</dd></div>
        </dl>
      </header>
      <CampaignGraph campaign={data} />
      <div className="detail-columns">
        <Panel title="Associated indicators" className="record-section">{data.indicators.length ? <IndicatorTable indicators={data.indicators} /> : <Empty text="No indicator summaries are available." />}</Panel>
        <CampaignVerification campaign={data} />
      </div>
    </>}</ResourceState>
  </>;
}

function submissionIsProcessing(submission: Submission): boolean {
  return submission.stage !== 'PUBLISHED' && submission.stage !== 'REJECTED';
}

function submissionFailureMessage(reason?: string) {
  if (reason?.startsWith('Cardano anchoring pending;')) return 'The Cardano receipt could not be confirmed.';
  if (reason?.startsWith('Correlation service temporarily unavailable;')) return 'The service could not finish analyzing your report.';
  return reason ?? 'The service could not process your report.';
}

export function SubmissionDetail({ id, token, open, admin }: { id: string; token?: string; open: Open; admin: boolean }) {
  const { data, error } = useResource<Submission>(
    'submissions/' + encodeURIComponent(id), token, 1200,
    submissionIsProcessing
  );
  const index = data ? stages.findIndex((stage) => stage === data.stage) : -1;
  return <>
    <Back open={open} to={admin ? 'submissions' : 'log'} text={admin ? 'Back to submissions' : 'Back to log event'} />
    <header className="page-header workspace-heading detail-heading"><div><h1>Submission status</h1><p className="mono">{id}</p></div>{data && <Badge value={data.stage === 'REJECTED' ? 'failed' : data.stage.toLowerCase()} />}</header>
    <ResourceState data={data} error={error}>{data && <div className="detail-columns">
      <Panel title="Processing timeline" description={'Received in time window ' + dateTime(data.timeWindow)} className="detail-panel submission-timeline">
        <ol className="timeline">{stages.map((stage, step) => {
          const complete = step < index || data.stage === 'PUBLISHED';
          const current = step === index && !complete;
          return <li key={stage} className={complete ? 'complete' : undefined} aria-current={current ? 'step' : undefined}>
            {complete ? <Check size={18} aria-hidden="true" /> : <Circle size={18} aria-hidden="true" />}
            <span>{label(stage.toLowerCase())}</span>
            <small className="timeline-stage-label">Current stage</small>
          </li>;
        })}</ol>
        {data.stage === 'REJECTED' && <ErrorNotice text={submissionFailureMessage(data.failureReason)} />}
        {data.campaignId && <div className="panel-copy"><TextAction onClick={() => open('campaign/' + data.campaignId)}>Inspect linked campaign</TextAction></div>}
      </Panel>
      <Verification verified={data.proofVerified} receiptId={data.receiptId} open={open} />
    </div>}</ResourceState>
  </>;
}

export function ReceiptDetail({ id, token, open }: { id: string; token?: string; open: Open }) {
  const { data, error } = useResource<Receipt>('receipts/' + encodeURIComponent(id), token);
  const explorer = data && !data.demo && /^[a-f\d]{64}$/i.test(data.txHash) ? 'https://preprod.cardanoscan.io/transaction/' + data.txHash : undefined;
  return <>
    <Back open={open} to="dashboard" text="Back to overview" />
    <header className="page-header workspace-heading detail-heading"><div><h1>Cardano receipt</h1><p>Commitment and transaction reference</p></div></header>
    <ResourceState data={data} error={error}>{data && <Panel title="Anchoring record" className="detail-panel receipt-record">
      <div className="panel-copy"><dl className="receipt-fields">
        <div><dt>Network</dt><dd>Cardano Preprod {data.demo ? 'simulation' : ''}</dd></div>
        <div><dt>Time window</dt><dd>{dateTime(data.timeWindow)}</dd></div>
        <div className="receipt-hash"><dt>Transaction hash</dt><dd><code>{data.txHash}</code></dd></div>
        <div className="receipt-hash"><dt>Commitment</dt><dd><code>{data.commitment}</code></dd></div>
      </dl>
        {explorer ? <a href={explorer} className="text-action" target="_blank" rel="noopener noreferrer">Open in Cardanoscan <ArrowUpRight size={15} /></a>
          : <p className="small-muted">A live explorer reference is unavailable for this receipt.</p>}
      </div>
    </Panel>}</ResourceState>
  </>;
}

function IndicatorTable({ indicators, open }: { indicators: Indicator[]; open?: Open }) {
  if (!indicators.length) return <Empty text="No indicators match these filters." />;
  return <TableRegion label="Indicators"><table><thead><tr><th>Observable / hash</th><th>Type</th><th>Category</th><th>Confidence</th><th>Corroboration</th>{open && <th>Campaign</th>}</tr></thead>
    <tbody>{indicators.map((item) => <tr key={item.hash + item.detectedAt}><td><code>{item.value}</code><small className="hash-line" title={item.hash}>{item.hash}</small></td><td>{label(item.type)}</td><td>{label(item.category)}</td><td><Badge value={item.confidence} /></td><td>{item.corroboration}</td>
    {open && <td>{item.campaignId ? <TextAction onClick={() => open('campaign/' + item.campaignId)}>Investigate</TextAction> : 'Unavailable'}</td>}</tr>)}</tbody></table></TableRegion>;
}

export function IndicatorsView({ open }: { open: Open }) {
  const { data, error } = useResource<Indicator[]>('threats/feed');
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [category, setCategory] = useState('');
  const [confidence, setConfidence] = useState('');
  const [sector, setSector] = useState('');
  const [since, setSince] = useState('');
  const filtered = data?.filter((item) => (!type || item.type === type) && (!category || item.category === category) &&
    (!confidence || item.confidence === confidence) && (!sector || item.sector === sector) && (!since || item.detectedAt.slice(0, 10) >= since) &&
    (item.value.toLowerCase().includes(query.trim().toLowerCase()) || item.hash.includes(query.trim().toLowerCase())));
  const unique = (key: 'category' | 'type' | 'sector') => [...new Set((data ?? []).flatMap((item) => item[key] ?? []))];
  return <>
    <header className="page-header workspace-heading admin-heading"><div><h1>Indicators</h1><p>Find a shared threat indicator and open its linked campaign.</p></div></header>
    <Panel title="Indicator feed" description={data && `${filtered?.length ?? 0} of ${data.length} indicators`} className="record-section">
      <div className="record-filters indicator-filters" role="group" aria-label="Filter indicators">
        <label className="search-field record-search"><Search size={18} aria-hidden="true" /><input type="search" aria-label="Search indicators" placeholder="Search by indicator or hash" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <Filter name="Type" allLabel="Any type" value={type} onChange={setType} options={unique('type')} />
        <Filter name="Category" allLabel="Any category" value={category} onChange={setCategory} options={unique('category')} />
        <Filter name="Confidence" allLabel="Any confidence" value={confidence} onChange={setConfidence} options={['unverified', 'corroborated', 'validated']} />
        <Filter name="Sector" allLabel="Any sector" value={sector} onChange={setSector} options={unique('sector')} />
        <label className="record-date"><span>Observed since</span><input aria-label="Observed on or after" type="date" value={since} onChange={(event) => setSince(event.target.value)} /></label>
      </div>
      <ResourceState data={data} error={error}><IndicatorTable indicators={filtered ?? []} open={open} /></ResourceState>
    </Panel>
  </>;
}

export function SubmissionMonitor({ open }: { open: Open }) {
  const { data, error } = useResource<Submission[]>('admin/submissions', undefined, 2000);
  const [filter, setFilter] = useState('');
  const matching = data?.filter((item) => !filter || item.stage === filter);
  const processing = data?.filter(submissionIsProcessing).length;
  const published = data?.filter(({ stage }) => stage === 'PUBLISHED').length ?? 0;
  const formatStage = (stage: string) => stage === 'REJECTED' ? 'Failed' : label(stage.toLowerCase());
  return <>
    <header className="page-header workspace-heading admin-heading"><div><h1>Submission monitor</h1><p>Follow anonymous reports through verification and publication.</p></div></header>
    {data && <dl className="admin-counts" aria-label="Submission totals">
      <div><dt>Processing</dt><dd>{processing}</dd></div>
      <div><dt>Published</dt><dd>{published}</dd></div>
      <div><dt>Failed</dt><dd>{data.length - (processing ?? 0) - published}</dd></div>
    </dl>}
    <Panel title="Processing records" className="record-section" action={<select aria-label="Stage" value={filter} onChange={(event) => setFilter(event.target.value)}>
      <option value="">All stages</option>{[...stages, 'REJECTED'].map((stage) => <option key={stage} value={stage}>{formatStage(stage)}</option>)}
    </select>}>
      <ResourceState data={data} error={error}>{matching?.length ? <ul className="admin-submission-list">
        {matching.map((item) => <li key={item.id}><div><code>{item.id}</code><time dateTime={item.timeWindow}>{dateTime(item.timeWindow)}</time></div>
          <Badge value={item.stage === 'REJECTED' ? 'failed' : item.stage.toLowerCase()} />
          <TextAction onClick={() => open('submission/' + item.id)}>View status</TextAction>
        </li>)}</ul> : <Empty text={data?.length ? 'No submissions match this stage.' : 'No reports have been submitted yet.'} />}</ResourceState>
    </Panel>
  </>;
}

export function ActivityView({ open }: { open: Open }) {
  const { data, error } = useResource<Activity[]>('admin/activity', undefined, 3000);
  const [kind, setKind] = useState('');
  const [since, setSince] = useState('');
  const matching = data?.filter((item) => (!kind || item.kind === kind) && (!since || item.at.slice(0, 10) >= since));
  return <>
    <header className="page-header workspace-heading admin-heading"><div><h1>Activity log</h1><p>Review account changes, report activity, and published warnings.</p></div></header>
    <Panel title="Consortium activity" className="record-section" description={data && `${matching?.length ?? 0} of ${data.length} events`}>
      <div className="record-filters" role="group" aria-label="Filter activity">
        <Filter name="Event type" allLabel="All event types" value={kind} onChange={setKind} options={['Account', 'Submission', 'Warning']} />
        <label className="record-date"><span>From</span><input aria-label="Activity on or after" type="date" value={since} onChange={(event) => setSince(event.target.value)} /></label>
      </div>
      <ResourceState data={data} error={error}>{matching?.length ? <ol className="admin-activity-list">
        {matching.map((item) => <li key={item.id}>
          <div className="activity-time"><time dateTime={item.at}>{dateTime(item.at)}</time>{item.kind === 'Submission' && <small>Report time window</small>}</div>
          <div><Badge value={item.kind} /><p>{label(item.kind === 'Submission' ? item.description.toLowerCase() : item.description)}</p></div>
          {item.reference && <TextAction onClick={() => open(item.kind.toLowerCase() + '/' + item.reference)}>View record</TextAction>}
        </li>)}
      </ol> : <Empty text="No activity matches these filters." />}</ResourceState>
    </Panel>
  </>;
}
