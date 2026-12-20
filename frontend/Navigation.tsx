import { useRef, useState, useEffect } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  X,
  Plane,
  Truck,
  Warehouse,
  Store,
  Sprout,
} from 'lucide-react'
const pages = { overview: 'Overview', operations: 'Operations', lab: 'Allocation Lab' }
type View = keyof typeof pages
const current = (): View =>
  location.hash === '#lab' ? 'lab' : location.hash === '#operations' ? 'operations' : 'overview'
export function useView() {
  const [view, update] = useState(current)
  useEffect(() => {
    const change = () => update(current())
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  return view
}
const delhi = 'https://sansad.in/getFile/loksabhaquestions/annex/187/AU4482_Qw1vG3.pdf?source=pqals'
const pune =
  'https://timesofindia.indiatimes.com/city/pune/from-mahabaleshwars-strawberries-to-mavals-roses-indigo-flight-chaos-leaves-produce-stuck-in-cargo-hold-at-pune-airport/articleshow/125821201.cms'
export function Navigation({ view }: { view: View }) {
  const dialog = useRef<HTMLDialogElement>(null)
  return (
    <>
      <div className="mast">
        <div>
          <a className="brand" href="#overview">
            <svg width="33" height="33" viewBox="0 0 40 40" aria-hidden>
              <path fill="currentColor" d="M4 21Q4 5 35 4Q36 36 14 33L25 15 8 31Z" />
              <circle cx="6" cy="35" r="3" fill="currentColor" />
            </svg>
            FreshRoute
          </a>
          <nav>
            {Object.entries(pages).map(([key, name]) => (
              <a key={key} href={'#' + key} aria-current={view === key ? 'page' : undefined}>
                {name}
              </a>
            ))}
          </nav>
          <button onClick={() => dialog.current?.showModal()}>
            <BookOpen size={17} />
            How it works
          </button>
        </div>
      </div>
      <dialog
        ref={dialog}
        aria-labelledby="method"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close()
        }}
      >
        <article>
          <button aria-label="Close" onClick={() => dialog.current?.close()}>
            <X />
          </button>
          <h2 id="method">How it works</h2>
          <p>
            Each simulated strawberry shipment starts at Pune airport. Adjust the Delhi delay to compare
            four routes.
          </p>
          <ul>
            <li>
              <Plane /> Wait at 26°C, then fly five hours to Delhi.
            </li>
            <li>
              <Truck /> Divert to Mumbai in a reefer for six hours at 4°C.
            </li>
            <li>
              <Warehouse /> Store at 4°C during the delay, then fly to Delhi.
            </li>
            <li>
              <Store /> Sell at Pune mandi after one hour at 22°C.
            </li>
          </ul>
          <h3>Quality and recovery</h3>
          <p>
            The model applies exponential decay to every leg. The hourly rate starts at 0.005 at 4°C and
            doubles per 10°C rise. Weight × destination price × remaining quality gives gross proceeds.
            Subtract incremental costs after rounding both to whole rupees.
          </p>
          <h3>When to divert</h3>
          <p>
            Breakeven is the first whole minute in 48 hours when an available alternative beats waiting.
            Each lot is ranked independently. Only a confirmed claim uses the shared slot.
          </p>
          <h3>What’s real?</h3>
          <p>
            AWS Lambda and DynamoDB process real requests. Prices, delays, freight, temperature, capacity
            and quality are illustrative. Estimates are not validated predictions, food safety advice or
            guaranteed savings. No external truck is booked.
          </p>
          <a href={delhi} target="_blank" rel="noreferrer">
            Lok Sabha · Delhi fog ↗
          </a>
          　
          <a href={pune} target="_blank" rel="noreferrer">
            Times of India · Pune cargo ↗
          </a>
        </article>
      </dialog>
    </>
  )
}
export function Overview() {
  return (
    <main className="overview">
      <section className="intro">
        <div>
          <div className="kicker">
            <Sprout size={20} /> Perishable logistics · Pune to Delhi
          </div>
          <h1>
            The flight can wait.
            <br />
            <i>The strawberries can't.</i>
          </h1>
          <p>
            FreshRoute helps agricultural shippers decide when waiting becomes more expensive than
            diverting their cargo.
          </p>
          <div className="actions">
            <a href="#operations">
              Launch simulation <ArrowRight size={19} />
            </a>
            <a href="#lab">
              Explore allocation lab <ArrowUpRight size={17} />
            </a>
          </div>
          <small>Simulated data · Real AWS transactions</small>
        </div>
        <img src="/harvest.png" alt="Illustration of strawberries packed in green transport crates" />
      </section>
      <section className="context">
        <h2>
          Two disruptions.
          <br />
          One simulated route.
        </h2>
        <div>
          <a href={delhi} target="_blank" rel="noreferrer">
            Delhi · Winter fog <ArrowUpRight />
          </a>
          <p>
            Fog at Delhi airport caused <b>589 cancellations</b> and <b>538 delays</b> from 10 December
            2025 to 10 February 2026.
          </p>
        </div>
        <div>
          <a href={pune} target="_blank" rel="noreferrer">
            Pune · IndiGo disruption <ArrowUpRight />
          </a>
          <p>
            Separately, during the December 2025 IndiGo disruption, Pune airport cargo fell from about{' '}
            <b>180–190 metric tonnes to 90</b>.
          </p>
        </div>
      </section>
    </main>
  )
}
