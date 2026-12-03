import { escape, packageStatus, priorityLabel, productTitle } from '../../app/ui.js'

export function packingPrintView({ draft, packages }) {
  const products = new Map(draft.products.map(product => [product.id, product]))
  const families = new Map(draft.families.map(family => [family.id, family]))

  return `<section class="packing-print" aria-label="Лист фасовки продуктовых наборов">
    <h1>Лист фасовки продуктовых наборов</h1>
    <p><strong>Смена:</strong> ${escape(draft.name)}</p>
    ${draft.warehouse.address ? `<p><strong>Пункт фасовки:</strong> ${escape(draft.warehouse.address)}</p>` : ''}
    <p><strong>Пакетов по плану:</strong> ${packages.length}</p>
    ${packages.map(pack => `<table>
      <colgroup><col class="print-number"><col><col class="print-quantity"><col class="print-unit"></colgroup>
      <thead>
        <tr><th colspan="4" class="print-package">Пакет №${pack.number} · ${escape(families.get(pack.familyId).name)} · ${priorityLabel(families.get(pack.familyId))} · ${packageStatus[pack.status]}</th></tr>
        <tr><th scope="col">№</th><th scope="col">Наименование продукта</th><th scope="col">Кол-во</th><th scope="col">Ед. учёта</th></tr>
      </thead>
      <tbody>${pack.lines.map((line, index) => {
        const product = products.get(line.productId)
        return `<tr><td>${index + 1}</td><td>${escape(productTitle(product))}</td>
          <td>${line.quantity}</td><td>${escape(product.unit)}</td></tr>`
      }).join('')}</tbody>
    </table>`).join('')}
    <footer>Ответственный за фасовку _____________________ <span>Дата ____________</span></footer>
  </section>`
}
