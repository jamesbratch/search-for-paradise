/** A minimal synthetic Timetable Service page with one ferry route between two slugs. */
export const timetablePage = (from: string, to: string) => `
<div class="one2go-route-container">
  <div class="one2go-route-header">
    <a target="_blank" href="https://12go.asia/en/travel/${from}/${to}?z=17995494&curr=USD">From - To</a>
    <a class="one2go-buy-button" target="_blank" href="https://12go.asia/en/travel/${from}/${to}?z=17995494&curr=USD">More info / Tickets</a>
  </div>
  <table class="one2go-timetable"><tbody>
    <tr><td class="one2go-route-name" colspan="2">
      <a target="_blank" href="https://12go.asia/en/ferry/${from}/${to}?z=17995494&curr=USD">Ferry From - To</a>
      <span class="one2go-route-info">
        <span class="one2go-route-price">$ 10.00&ndash;20.00</span>
        <span class="one2go-route-duration">1h &ndash; 2h</span>
      </span>
    </td></tr>
    <tr><td class="one2go-trips" colspan="2"><ul>
      <li><b class="one2go-right">→</b>&nbsp;<span class="one2go-class">Ferry</span>
        <span class="one2go-departures">09:00</span></li>
    </ul></td></tr>
  </tbody></table>
</div>`;
