import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowRight, AudioLines, Camera, Globe2, Hexagon, Languages, MapPinned, Radio, ShieldAlert, Watch,
} from 'lucide-react';
import Grainient from '@/components/Grainient';
import SplitText from '@/components/SplitText';
import LanguageCycle from '@/components/app/LanguageCycle';
import ReviewImpact from '@/components/app/ReviewImpact';
import CountUp from '@/components/CountUp';
import SpotlightCard from '@/components/SpotlightCard';
import LogoLoop from '@/components/LogoLoop';
import { PriorityChip, ServiceChip, SignalMark, Wordmark } from '@/components/app/brand';

const STATS = [
  { to: 56000, suffix: '', label: 'calls hit Houston 911 in about a day during Hurricane Harvey, against a normal 8,000.', source: 'NPR, 2017', href: 'https://www.npr.org/sections/alltechconsidered/2017/08/28/546831780/texas' },
  { to: 72, suffix: ' h', label: 'some residents waited for a high-water rescue, a Houston Chronicle review of 120,000 calls found.', source: 'Houston Chronicle, 2018', href: 'https://www.pressreader.com/usa/houston-chronicle-sunday/20180610/281560881493724' },
  { to: 213, suffix: '×', label: 'normal traffic took down Hawke’s Bay’s emergency website during a red-zone evacuation.', source: 'Hawke’s Bay CDEM', href: 'https://www.hbemergency.govt.nz/news/article/79/civil-defence-in-hawkes-bay-reassures-public-it-has-resolved-website-issues' },
  { to: 1.8, suffix: 'M', decimals: 1, label: 'tweets researchers sifted for calls for help after the 2023 Türkiye earthquakes.', source: 'arXiv 2302.13403', href: 'https://arxiv.org/abs/2302.13403' },
];

const STEPS = [
  { n: '01', title: 'Report', body: 'Anyone, any phone, any language. Type, speak or snap a photo — no app, no account.', services: ['CloudFront', 'API Gateway', 'S3'], icon: Radio },
  { n: '02', title: 'Understand', body: 'The photo is read, the language detected, the words translated for responders.', services: ['Rekognition', 'Amazon Nova', 'Polly'], icon: Languages },
  { n: '03', title: 'Triage', body: 'P1 to P4 with category, people count, hazards and a one-line rationale.', services: ['Amazon Bedrock'], icon: ShieldAlert },
  { n: '04', title: 'Route', body: 'The pin lands in a rescue team’s zone and the report is theirs, instantly.', services: ['Location Service', 'EventBridge'], icon: MapPinned },
  { n: '05', title: 'Buzz', body: 'That team’s Galaxy Watch vibrates with the who, what and where.', services: ['Lambda', 'Web Push', 'SNS'], icon: Watch },
];

const FEATURES = [
  { icon: Globe2, title: 'Any language, any input', body: 'Spanish, Vietnamese, Arabic, Hindi, Chinese, English. Text, voice or photo. The reply comes back in the language it was sent in.', tint: 'rgba(47,111,235,0.16)' },
  { icon: Camera, title: 'It looks at the photo', body: 'Amazon Rekognition labels the scene and Amazon Nova reads it — water at the window sill is not the same as water in the yard.', tint: 'rgba(242,163,58,0.2)' },
  { icon: Hexagon, title: 'Knows whose zone it is', body: 'Every rescue team owns a geofence. Reports are routed by Amazon Location Service the moment they land.', tint: 'rgba(31,157,107,0.18)' },
  { icon: Watch, title: 'Buzzes the right wrist', body: 'P1 and P2 reports vibrate the watch of the team that owns the zone. No app to install — it is a web push.', tint: 'rgba(229,55,43,0.16)' },
  { icon: AudioLines, title: 'Talks back', body: 'A calm spoken reply with vetted safety guidance, voiced by Amazon Polly. The model never improvises safety advice.', tint: 'rgba(122,90,248,0.16)' },
  { icon: Radio, title: 'A sitrep in one click', body: 'Amazon Nova Pro turns the last 120 reports into a situation report for the incident commander.', tint: 'rgba(14,26,43,0.12)' },
];

const SERVICES = [
  'Amazon Bedrock', 'Amazon Nova', 'Amazon Rekognition', 'Amazon Polly', 'Amazon Location Service', 'Amazon EventBridge',
  'AWS Lambda', 'Amazon API Gateway', 'Amazon DynamoDB', 'Amazon S3', 'Amazon CloudFront', 'Amazon Cognito',
  'Amazon SNS', 'Amazon CloudWatch', 'AWS IAM', 'AWS CDK',
];

export default function Landing() {
  return (
    <div className="grain min-h-screen overflow-x-hidden">
      <Nav />
      <Hero />
      <Stats />
      <HowItWorks />
      <ReviewImpact />
      <Features />
      <ServicesStrip />
      <ClosingCta />
      <Footer />
    </div>
  );
}

function Nav() {
  return (
    <header className="sticky top-0 z-40 border-b border-line/70 bg-paper/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Wordmark />
        <nav className="hidden items-center gap-8 text-sm text-muted md:flex">
          <a href="#how" className="hover:text-ink">How it works</a>
          <a href="#why" className="hover:text-ink">Why it matters</a>
          <a href="#review" className="hover:text-ink">The review</a>
          <a href="#features" className="hover:text-ink">Features</a>
          <Link to="/console" className="hover:text-ink">Responder console</Link>
        </nav>
        <Link
          to="/report"
          className="inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper shadow-card transition hover:bg-ink-2"
        >
          <span className="size-1.5 rounded-full bg-signal" /> Send a report
        </Link>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className="relative px-3 pt-3 sm:px-4">
      <div className="relative mx-auto max-w-[1400px] overflow-hidden rounded-[32px] border border-line/80 shadow-card">
        <div className="absolute inset-0 bg-[radial-gradient(60%_80%_at_85%_20%,#F9CFC0_0%,transparent_60%),radial-gradient(50%_70%_at_10%_90%,#D6E3F7_0%,transparent_60%),radial-gradient(40%_60%_at_55%_60%,#F8E3BD_0%,transparent_65%)] bg-paper" />
        <div className="absolute inset-0 opacity-90">
          <Grainient
            colors={['#F7F4EE', '#F9D3C4', '#F8E5C2', '#D9E5F7', '#F3EEE6']}
            speed={0.22}
            grainAmount={0.05}
            softness={0.85}
            contrast={0.9}
            saturation={1}
            interactive
            style={{ width: '100%', height: '100%' }}
          />
        </div>
        <div className="absolute inset-0 dot-grid opacity-40 [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />

        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-5 pb-16 pt-14 sm:px-8 lg:grid-cols-[1.1fr_0.9fr] lg:pb-24 lg:pt-20">
          <div>
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-signal/20 bg-card/70 px-3 py-1.5 text-xs font-medium text-signal-deep shadow-card backdrop-blur">
              <SignalMark className="size-4" /> Disaster distress reporting, triaged by AI on AWS
            </div>
            <SplitText
              tag="h1"
              text="When 911 jams, the first signal still gets through."
              className="font-display text-[44px] leading-[1.02] text-ink sm:text-6xl lg:text-[84px]"
              splitType="words"
              effect="rise"
              delay={45}
              duration={0.9}
              textAlign="left"
              trigger="load"
            />
            <p className="mt-7 max-w-xl text-lg leading-relaxed text-ink-2/85">
              Anyone can report an emergency from any phone —{' '}
              <LanguageCycle
                items={['en español', 'bằng tiếng Việt', 'بالعربية', 'हिंदी में', '用中文', 'in English']}
                className="rounded-lg bg-ink px-2.5 py-0.5 text-paper"
              />{' '}
              — by text, voice or photo. FirstSignal triages it in seconds, puts it on the map, and buzzes the watch of the rescue team whose zone it’s in.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Link to="/report" className="group inline-flex items-center gap-2 rounded-full bg-signal px-6 py-3.5 text-base font-semibold text-white shadow-[0_10px_30px_-10px_rgb(229_55_43/0.7)] transition hover:bg-signal-deep">
                Send a report <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
              </Link>
              <Link to="/console" className="inline-flex items-center gap-2 rounded-full border border-ink/15 bg-card/80 px-6 py-3.5 text-base font-medium text-ink backdrop-blur transition hover:bg-card">
                Open responder console
              </Link>
            </div>
            <p className="mt-5 text-xs text-muted">Demo system with synthetic data. In a real emergency, call 911.</p>
          </div>
          <ProductShot />
        </div>
      </div>
    </section>
  );
}

function ProductShot() {
  return (
    <div className="relative mx-auto h-[440px] w-full max-w-[480px] sm:h-[500px]">
      {/* citizen message */}
      <motion.div
        initial={{ opacity: 0, y: 30, rotate: -6 }}
        animate={{ opacity: 1, y: 0, rotate: -4 }}
        transition={{ delay: 0.5, duration: 0.8, ease: [0.2, 0.7, 0.1, 1] }}
        className="absolute left-0 top-2 w-[78%] rounded-3xl border border-line bg-card p-5 shadow-float"
      >
        <div className="flex items-center justify-between text-[11px] text-muted">
          <span className="font-mono">Citizen · 22:41</span>
          <span className="rounded-full bg-sky-soft px-2 py-0.5 font-medium text-sky">Spanish → English</span>
        </div>
        <p className="mt-3 text-[15px] leading-snug text-ink">
          “Por favor ayuda, el agua está subiendo. Estamos en el segundo piso con mi abuela que no puede caminar y dos niños.”
        </p>
        <div className="mt-4 flex flex-wrap gap-1.5">
          {['Flood', 'Water', 'House', 'Roof'].map(l => (
            <span key={l} className="rounded-md bg-paper-2 px-2 py-0.5 font-mono text-[10px] text-ink-2">{l}</span>
          ))}
          <span className="rounded-md px-1 py-0.5 font-mono text-[10px] text-muted">via Rekognition</span>
        </div>
      </motion.div>

      {/* triage card */}
      <motion.div
        initial={{ opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.9, duration: 0.8, ease: [0.2, 0.7, 0.1, 1] }}
        className="absolute right-0 top-[150px] w-[82%] rounded-3xl border border-line bg-card p-5 shadow-float"
      >
        <div className="flex items-center justify-between">
          <PriorityChip priority="P1" long />
          <span className="font-mono text-[11px] text-muted">triaged in 2.8 s</span>
        </div>
        <h3 className="mt-3 font-display text-2xl leading-tight text-ink">Rising water · 4 people</h3>
        <p className="mt-1 text-sm text-ink-2/80">Grandmother can’t walk, two children, second floor. Bellaire, TX 77401.</p>
        <div className="mt-4 flex items-center gap-2 rounded-2xl bg-paper px-3 py-2.5 text-xs text-ink-2">
          <span className="size-2 rounded-full" style={{ background: '#E5372B' }} />
          Routed to <b className="font-semibold">Bayou Water Rescue</b>
          <span className="ml-auto font-mono text-muted">zone · Meyerland</span>
        </div>
      </motion.div>

      {/* watch */}
      <motion.div
        initial={{ opacity: 0, scale: 0.85, y: 30 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ delay: 1.4, duration: 0.7, type: 'spring', bounce: 0.35 }}
        className="absolute bottom-0 left-[6%] sm:left-[10%]"
      >
        <GalaxyWatch />
      </motion.div>
    </div>
  );
}

export function GalaxyWatch({ title = 'P1 · Trapped', line = '3 people · Meyerland', sub = 'Water at 2nd floor' }: { title?: string; line?: string; sub?: string }) {
  return (
    <div className="relative size-[176px]">
      <div className="absolute -inset-3 rounded-full bg-signal/20 blur-2xl animate-pulse" />
      <div className="relative size-full rounded-full bg-gradient-to-b from-[#3a4250] to-[#11161d] p-[9px] shadow-float">
        <div className="relative flex size-full flex-col items-center justify-center rounded-full bg-[#06080b] text-center ring-1 ring-white/10">
          <span className="relative mb-2 flex size-6 items-center justify-center">
            <span className="absolute inset-0 rounded-full bg-signal/50 animate-ping-slow" />
            <span className="relative size-3 rounded-full bg-signal" />
          </span>
          <div className="font-mono text-[12px] font-semibold text-white">{title}</div>
          <div className="mt-0.5 text-[11px] text-white/75">{line}</div>
          <div className="mt-0.5 text-[10px] text-white/45">{sub}</div>
          <div className="mt-2 rounded-full bg-white/10 px-2.5 py-0.5 text-[9px] uppercase tracking-wider text-white/70">now</div>
        </div>
      </div>
      <div className="absolute -right-[5px] top-[46px] h-6 w-[6px] rounded-r bg-[#2a313b]" />
      <div className="absolute -right-[5px] top-[96px] h-6 w-[6px] rounded-r bg-[#2a313b]" />
    </div>
  );
}

function Stats() {
  return (
    <section id="why" className="mx-auto max-w-7xl px-5 py-24 sm:px-8">
      <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-signal">Why it matters</p>
          <h2 className="mt-4 font-display text-4xl leading-[1.05] text-ink sm:text-5xl">
            Disaster systems fail at the exact moment they’re needed.
          </h2>
          <p className="mt-5 max-w-md text-ink-2/80">
            The surge <i>is</i> the disaster. When phone lines jam, people turn to whatever still works — and someone has
            to find the cry for help in the flood of messages.
          </p>
        </div>
        <div className="grid gap-px overflow-hidden rounded-3xl border border-line bg-line sm:grid-cols-2">
          {STATS.map(s => (
            <div key={s.label} className="bg-card p-7">
              <div className="font-display text-6xl leading-none text-ink tabular">
                <CountUp to={s.to} decimals={s.decimals ?? 0} separator="," duration={2.2} trigger="view" />
                <span className="text-signal">{s.suffix}</span>
              </div>
              <p className="mt-4 text-sm leading-relaxed text-ink-2/85">{s.label}</p>
              <a href={s.href} target="_blank" rel="noreferrer" className="mt-3 inline-block font-mono text-[11px] text-muted underline-offset-2 hover:underline">
                {s.source} ↗
              </a>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section id="how" className="relative border-y border-line bg-paper-2/60">
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-signal">How it works</p>
            <h2 className="mt-4 max-w-2xl font-display text-4xl leading-[1.05] text-ink sm:text-5xl">From a cry for help to a buzzing wrist in seconds.</h2>
          </div>
          <p className="max-w-sm text-sm text-muted">Every step runs on managed AWS services. No servers to patch at 3 a.m. while the water is rising.</p>
        </div>
        <ol className="mt-14 grid gap-4 md:grid-cols-5">
          {STEPS.map((s, i) => (
            <motion.li
              key={s.n}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-60px' }}
              transition={{ delay: i * 0.08, duration: 0.6 }}
              className="relative flex flex-col rounded-3xl border border-line bg-card p-6 shadow-card"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-muted">{s.n}</span>
                <span className="flex size-9 items-center justify-center rounded-xl bg-paper text-ink">
                  <s.icon className="size-4" />
                </span>
              </div>
              <h3 className="mt-6 font-display text-3xl text-ink">{s.title}</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-ink-2/80">{s.body}</p>
              <div className="mt-5 flex flex-wrap gap-1.5">
                {s.services.map(x => <ServiceChip key={x}>{x}</ServiceChip>)}
              </div>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Features() {
  return (
    <section id="features" className="mx-auto max-w-7xl px-5 py-24 sm:px-8">
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-signal">Built for the worst night of someone’s life</p>
      <h2 className="mt-4 max-w-3xl font-display text-4xl leading-[1.05] text-ink sm:text-5xl">Small details that matter when the power is out and the water is rising.</h2>
      <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map(f => (
          <SpotlightCard key={f.title} theme="light" spotlightColor={f.tint} className="rounded-3xl border border-line bg-card p-7 shadow-card">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-paper text-ink">
              <f.icon className="size-5" />
            </span>
            <h3 className="mt-6 text-xl font-semibold tracking-tight text-ink">{f.title}</h3>
            <p className="mt-2 text-[15px] leading-relaxed text-ink-2/80">{f.body}</p>
          </SpotlightCard>
        ))}
      </div>
    </section>
  );
}

function ServicesStrip() {
  return (
    <section className="border-y border-line bg-card/60 py-10">
      <p className="mb-6 text-center font-mono text-[11px] uppercase tracking-[0.2em] text-muted">Running on</p>
      <LogoLoop
        logos={SERVICES.map(s => ({ node: <span className="whitespace-nowrap font-display text-2xl text-ink/80">{s}</span>, title: s }))}
        speed={40}
        gap={56}
        logoHeight={32}
        fadeOut
        fadeOutColor="#F7F4EE"
        pauseOnHover
        ariaLabel="AWS services used by FirstSignal"
      />
    </section>
  );
}

function ClosingCta() {
  return (
    <section className="mx-auto max-w-7xl px-5 py-24 sm:px-8">
      <div className="relative overflow-hidden rounded-[32px] bg-ink px-8 py-16 text-paper sm:px-14">
        <div className="absolute -right-20 -top-20 size-80 rounded-full bg-signal/30 blur-3xl" />
        <div className="absolute -bottom-24 left-1/3 size-72 rounded-full bg-sky/20 blur-3xl" />
        <div className="relative grid items-center gap-10 lg:grid-cols-[1.3fr_0.7fr]">
          <div>
            <h2 className="font-display text-4xl leading-[1.05] sm:text-6xl">See it work, end to end.</h2>
            <p className="mt-5 max-w-xl text-paper/75">
              Send a report from your phone, then watch it land on the responder map — and, if you’ve enabled wrist alerts, on a Samsung Galaxy Watch.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/report" className="inline-flex items-center gap-2 rounded-full bg-signal px-6 py-3.5 font-semibold text-white hover:bg-signal-deep">
                Send a test report <ArrowRight className="size-4" />
              </Link>
              <Link to="/console" className="inline-flex items-center gap-2 rounded-full border border-paper/25 px-6 py-3.5 font-medium text-paper hover:bg-paper/10">
                Responder console
              </Link>
            </div>
          </div>
          <div className="flex justify-center lg:justify-end">
            <GalaxyWatch title="P2 · Medical" line="Elderly · Fifth Ward" sub="Needs insulin today" />
          </div>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-5 py-10 text-sm text-muted sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <Wordmark />
        <p className="max-w-xl text-xs leading-relaxed">
          FirstSignal is a hackathon prototype for the AWS “Let the Agent Review You” challenge. All reports shown are synthetic.
          It is not an emergency service — <b className="text-ink">in an emergency, call 911</b>.
        </p>
      </div>
    </footer>
  );
}
