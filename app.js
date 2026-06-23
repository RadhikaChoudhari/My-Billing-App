const currencyFormatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

let partiesCache = [];
let itemsCache = [];

// ==========================================================================
// SYSTEM ROUTER
// ==========================================================================
function setupNavigation() {
    const menuItems = document.querySelectorAll('.sidebar-menu .menu-item');
    menuItems.forEach(item => {
        item.addEventListener('click', function() {
            menuItems.forEach(i => i.classList.remove('active'));
            this.classList.add('active');
            const targetHash = this.querySelector('a').getAttribute('href');
            document.querySelectorAll('.app-view').forEach(view => view.classList.remove('active-view'));
            
            if (targetHash === '#home') { document.getElementById('home-view').classList.add('active-view'); fetchDashboardMetrics(); }
            else if (targetHash === '#items') { document.getElementById('items-view').classList.add('active-view'); fetchInventoryItems(); }
            else if (targetHash === '#parties') { document.getElementById('parties-view').classList.add('active-view'); fetchParties(); }
            else if (targetHash === '#sales') { document.getElementById('sales-view').classList.add('active-view'); initSalesView(); }
            else if (targetHash === '#purchase') { document.getElementById('purchase-view').classList.add('active-view'); initPurchaseView(); }
            // Locate inside your setupNavigation() conditional switch list and insert:
            else if (targetHash === '#reports') { 
            document.getElementById('reports-view').classList.add('active-view'); 
            initReportsModule(); 
            }
        });
    });
}

// ==========================================================================
// DYNAMIC PURCHASE MODULE ENGINE
// ==========================================================================
async function initPurchaseView() {
    document.getElementById('purchase-creation-container').style.display = 'block';
    document.getElementById('purchase-history-container').style.display = 'none';
    document.getElementById('purchase-view-title').textContent = "Purchase Bill Terminal";
    document.getElementById('purchase-bill-id').value = "";
    document.getElementById('pur-bill-no').value = "";
    document.getElementById('pur-bill-no').readOnly = false;
    document.getElementById('pur-date').value = new Date().toISOString().split('T')[0];
    document.getElementById('purchase-items-tbody').innerHTML = '';

    document.getElementById('pur-new-name').value = "";
    document.getElementById('pur-new-phone').value = "";
    document.getElementById('pur-new-address').value = "";

    const partiesRes = await fetch('http://localhost:5000/api/parties');
    partiesCache = await partiesRes.json();
    
    const itemsRes = await fetch('http://localhost:5000/api/items');
    itemsCache = await itemsRes.json();

    populatePurchaseSupplierDropdown();
    addPurchaseItemRow();
}

function populatePurchaseSupplierDropdown() {
    const select = document.getElementById('pur-supplier-select');
    select.innerHTML = `
        <option value="">-- Choose Supplier --</option>
        <option value="__NEW_SUPPLIER__">[ + Register New Supplier Line ]</option>
    `;

    partiesCache.filter(p => p.type === 'Supplier').forEach(sup => {
        select.innerHTML += `<option value="${sup.name}">${sup.name}</option>`;
    });

    select.onchange = function() {
        const newSupBlock = document.getElementById('pur-new-supplier-fields');
        const existSupBlock = document.getElementById('pur-existing-supplier-display');

        if (this.value === "__NEW_SUPPLIER__") {
            newSupBlock.style.display = 'flex';
            existSupBlock.style.display = 'none';
        } else {
            newSupBlock.style.display = 'none';
            existSupBlock.style.display = 'flex';
            const supplier = partiesCache.find(p => p.name === this.value);
            document.getElementById('pur-supplier-phone').value = supplier ? supplier.phone : '';
            document.getElementById('pur-supplier-address').value = supplier ? supplier.address : '';
        }
    };
}

function addPurchaseItemRow(preFilledItem = null) {
    const tbody = document.getElementById('purchase-items-tbody');
    const tr = document.createElement('tr');

    let itemOptions = '<option value="">-- Select Product --</option>';
    itemsCache.forEach(i => {
        const selected = preFilledItem && preFilledItem.item_name === i.name ? 'selected' : '';
        itemOptions += `<option value="${i.name}" ${selected}>${i.name}</option>`;
    });

    const gstRates = [0, 5, 12, 18, 28];
    let gstOptions = '';
    gstRates.forEach(rate => {
        const selected = preFilledItem && preFilledItem.gst_rate === rate ? 'selected' : (rate === 0 ? 'selected' : '');
        gstOptions += `<option value="${rate}" ${selected}>${rate}%</option>`;
    });

    tr.innerHTML = `
        <td><select class="invoice-select row-pur-item-select">${itemOptions}</select></td>
        <td><input type="number" class="invoice-input row-pur-rate" value="${preFilledItem ? preFilledItem.rate : 0}"></td>
        <td><input type="number" class="invoice-input row-pur-qty" min="1" value="${preFilledItem ? preFilledItem.quantity : 1}"></td>
        <td><input type="number" class="invoice-input row-pur-taxable" readonly value="${preFilledItem ? preFilledItem.taxable_amount : 0}"></td>
        <td><select class="invoice-select row-pur-gst-rate">${gstOptions}</select></td>
        <td><input type="number" class="invoice-input row-pur-total" readonly value="${preFilledItem ? preFilledItem.total : 0}"></td>
        <td style="text-align:center;"><button class="btn-delete-row"><i class="fa-solid fa-trash-can"></i></button></td>
    `;

    const itemSelect = tr.querySelector('.row-pur-item-select');
    const rateInput = tr.querySelector('.row-pur-rate');
    const qtyInput = tr.querySelector('.row-pur-qty');
    const taxableInput = tr.querySelector('.row-pur-taxable');
    const gstSelect = tr.querySelector('.row-pur-gst-rate');
    const totalInput = tr.querySelector('.row-pur-total');

    itemSelect.onchange = function() {
        const prod = itemsCache.find(i => i.name === this.value);
        rateInput.value = prod ? prod.purchase_price : 0;
        calculatePurchaseRowMath(rateInput, qtyInput, taxableInput, gstSelect, totalInput);
    };

    rateInput.oninput = () => calculatePurchaseRowMath(rateInput, qtyInput, taxableInput, gstSelect, totalInput);
    qtyInput.oninput = () => calculatePurchaseRowMath(rateInput, qtyInput, taxableInput, gstSelect, totalInput);
    gstSelect.onchange = () => calculatePurchaseRowMath(rateInput, qtyInput, taxableInput, gstSelect, totalInput);

    tr.querySelector('.btn-delete-row').onclick = function() { tr.remove(); calculatePurchaseGrandTotals(); };
    tbody.appendChild(tr);
}

function calculatePurchaseRowMath(rateIn, qtyIn, taxableOut, gstSel, totalOut) {
    const rate = parseFloat(rateIn.value) || 0;
    const qty = parseFloat(qtyIn.value) || 0;
    const gstRate = parseFloat(gstSel.value) || 0;

    const taxableAmount = rate * qty;
    const totalWithTax = taxableAmount + (taxableAmount * (gstRate / 100));

    taxableOut.value = taxableAmount.toFixed(2);
    totalOut.value = totalWithTax.toFixed(2);

    calculatePurchaseGrandTotals();
}

function calculatePurchaseGrandTotals() {
    let totalTaxable = 0;
    let grandNetTotal = 0;

    document.querySelectorAll('#purchase-items-tbody tr').forEach(tr => {
        totalTaxable += parseFloat(tr.querySelector('.row-pur-taxable').value) || 0;
        grandNetTotal += parseFloat(tr.querySelector('.row-pur-total').value) || 0;
    });

    const taxPool = grandNetTotal - totalTaxable;

    document.getElementById('pur-summary-taxable').textContent = currencyFormatter.format(totalTaxable);
    document.getElementById('pur-summary-tax').textContent = currencyFormatter.format(taxPool);
    document.getElementById('purchase-grand-total').textContent = currencyFormatter.format(grandNetTotal);
}

function setupPurchaseActionHandlers() {
    document.getElementById('btn-add-purchase-row').onclick = () => addPurchaseItemRow();

    // VIEW LOG HISTORY LIST OVERRIDES
    document.getElementById('btn-view-purchase-history').onclick = async function() {
        document.getElementById('purchase-creation-container').style.display = 'none';
        document.getElementById('purchase-history-container').style.display = 'block';
        document.getElementById('purchase-view-title').textContent = "Purchase Invoice History Index";

        const res = await fetch('http://localhost:5000/api/purchase/history');
        const list = await res.json();
        const tbody = document.getElementById('purchase-history-tbody');
        tbody.innerHTML = '';

        list.forEach(pur => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><strong>${pur.bill_no}</strong></td>
                <td>${pur.date}</td>
                <td>${pur.party_name}</td>
                <td>${currencyFormatter.format(pur.total_taxable)}</td>
                <td><strong>${currencyFormatter.format(pur.grand_total)}</strong></td>
                <td><button class="btn-primary" style="padding:4px 8px; font-size:0.75rem;" onclick="loadPurchaseForEditing(${pur.id})"><i class="fa-solid fa-edit"></i> Edit Voucher</button></td>
            `;
            tbody.appendChild(tr);
        });
    };

    document.getElementById('btn-trigger-new-purchase').onclick = () => initPurchaseView();

    // DISPATCH SAVE & UPDATE TRANSACTIONS
    document.getElementById('btn-save-purchase').onclick = async function() {
        const purId = document.getElementById('purchase-bill-id').value;
        const manualBillNo = document.getElementById('pur-bill-no').value.trim();
        const supplierSelect = document.getElementById('pur-supplier-select').value;

        if (!manualBillNo) return alert("Please enter the Supplier's Purchase Invoice Number.");
        if (!supplierSelect) return alert("Please specify an active Vendor profile.");

        let finalName = supplierSelect;
        let finalPhone = document.getElementById('pur-supplier-phone').value;
        let finalAddress = document.getElementById('pur-supplier-address').value;

        // If creating a brand-new supplier line item inline
        if (supplierSelect === "__NEW_SUPPLIER__") {
            finalName = document.getElementById('pur-new-name').value.trim();
            finalPhone = document.getElementById('pur-new-phone').value.trim();
            finalAddress = document.getElementById('pur-new-address').value.trim();
            if (!finalName) return alert("Supplier Company Name cannot be empty.");

            // Safe background thread save to permanent parties registry table
            await fetch('http://localhost:5000/api/parties', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: finalName, type: 'Supplier', phone: finalPhone || 'N/A', gstin: 'URD', address: finalAddress || 'N/A' })
            });
        }

        const items = [];
        let missingSelection = false;

        document.querySelectorAll('#purchase-items-tbody tr').forEach(tr => {
            const name = tr.querySelector('.row-pur-item-select').value;
            const rate = parseFloat(tr.querySelector('.row-pur-rate').value) || 0;
            const quantity = parseFloat(tr.querySelector('.row-pur-qty').value) || 0;
            const taxable_amount = parseFloat(tr.querySelector('.row-pur-taxable').value) || 0;
            const gst_rate = parseFloat(tr.querySelector('.row-pur-gst-rate').value) || 0;
            const total = parseFloat(tr.querySelector('.row-pur-total').value) || 0;

            if (!name) missingSelection = true;
            else items.push({ item_name: name, rate, quantity, taxable_amount, gst_rate, total });
        });

        if (items.length === 0 || missingSelection) return alert("Please select a product for all item rows.");

        const tTaxable = items.reduce((acc, curr) => acc + curr.taxable_amount, 0);
        const gTotal = items.reduce((acc, curr) => acc + curr.total, 0);

        const payload = {
            bill_no: manualBillNo,
            date: document.getElementById('pur-date').value,
            party_name: finalName,
            phone: finalPhone || 'N/A',
            address: finalAddress || 'N/A',
            total_taxable: tTaxable,
            total_tax: gTotal - tTaxable,
            grand_total: gTotal,
            items
        };

        const url = purId ? `http://localhost:5000/api/purchase/orders/${purId}` : 'http://localhost:5000/api/purchase/orders';
        const method = purId ? 'PUT' : 'POST';

        const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        if (response.ok) {
            alert("Purchase Voucher recorded successfully! Inventory levels restocked.");
            initPurchaseView();
        } else {
            const errJson = await response.json();
            alert("Error: " + errJson.error);
        }
    };
}

// EDIT PREFILL CORRELATION LIFECYCLE
window.loadPurchaseForEditing = async function(id) {
    document.getElementById('purchase-creation-container').style.display = 'block';
    document.getElementById('purchase-history-container').style.display = 'none';
    document.getElementById('purchase-view-title').textContent = "Modify Purchase Record Entry";

    const res = await fetch(`http://localhost:5000/api/purchase/orders/${id}`);
    const data = await res.json();

    document.getElementById('purchase-bill-id').value = data.order.id;
    document.getElementById('pur-bill-no').value = data.order.bill_no;
    document.getElementById('pur-bill-no').readOnly = true;
    document.getElementById('pur-date').value = data.order.date;

    const partiesRes = await fetch('http://localhost:5000/api/parties');
    partiesCache = await partiesRes.json();
    populatePurchaseSupplierDropdown();

    document.getElementById('pur-supplier-select').value = data.order.party_name;
    document.getElementById('pur-supplier-phone').value = data.order.phone;
    document.getElementById('pur-supplier-address').value = data.order.address;
    document.getElementById('pur-new-supplier-fields').style.display = 'none';
    document.getElementById('pur-existing-supplier-display').style.display = 'flex';

    const itemsRes = await fetch('http://localhost:5000/api/items');
    itemsCache = await itemsRes.json();

    document.getElementById('purchase-items-tbody').innerHTML = '';
    data.items.forEach(lineItem => addPurchaseItemRow(lineItem));
    calculatePurchaseGrandTotals();
};

// ==========================================================================
// SALES, PARTIES & ITEMS LIFECYCLES (Retained unmodified components)
// ==========================================================================
async function initSalesView() {
    document.getElementById('invoice-creation-container').style.display = 'block'; document.getElementById('invoice-history-container').style.display = 'none'; document.getElementById('sales-view-title').textContent = "Sales Invoice Terminal"; document.getElementById('sale-invoice-id').value = ""; document.getElementById('sale-bill-no').value = ""; document.getElementById('sale-bill-no').readOnly = false; document.getElementById('sale-date').value = new Date().toISOString().split('T')[0]; document.getElementById('invoice-items-tbody').innerHTML = ''; document.getElementById('sale-new-customer-name').value = ""; document.getElementById('sale-new-customer-phone').value = ""; document.getElementById('sale-new-customer-address').value = "";
    const pr = await fetch('http://localhost:5000/api/parties'); partiesCache = await pr.json(); const ir = await fetch('http://localhost:5000/api/items'); itemsCache = await ir.json(); populateSalesCustomerDropdown(); addInvoiceItemRow();
}
function populateSalesCustomerDropdown() {
    const s = document.getElementById('sale-customer-select'); s.innerHTML = '<option value="">-- Choose Customer --</option><option value="__NEW__">[ + Add Non-Existing Walk-in Customer ]</option>';
    partiesCache.filter(p => p.type === 'Customer').forEach(party => { s.innerHTML += `<option value="${party.name}">${party.name}</option>`; });
    s.onchange = function() { const n = document.getElementById('new-customer-fields'); const e = document.getElementById('existing-customer-display'); if (this.value === "__NEW__") { n.style.display = 'flex'; e.style.display = 'none'; } else { n.style.display = 'none'; e.style.display = 'flex'; const p = partiesCache.find(x => x.name === this.value); document.getElementById('sale-customer-phone').value = p ? p.phone : ''; document.getElementById('sale-customer-address').value = p ? p.address : ''; } };
}
function addInvoiceItemRow(p = null) {
    const tbody = document.getElementById('invoice-items-tbody'); const tr = document.createElement('tr'); let opts = '<option value="">-- Select Product --</option>'; itemsCache.forEach(i => { opts += `<option value="${i.name}" ${p&&p.item_name===i.name?'selected':''}>${i.name}</option>`; });
    let gst = ''; [0, 5, 12, 18, 28].forEach(r => { gst += `<option value="${r}" ${p&&p.gst_rate===r?'selected':(r===18?'selected':'')}>${r}%</option>`; });
    tr.innerHTML = `<td><select class="invoice-select row-item-select">${opts}</select></td><td><input type="number" class="invoice-input row-rate" value="${p?p.rate:0}"></td><td><input type="number" class="invoice-input row-qty" min="1" value="${p?p.quantity:1}"></td><td><select class="invoice-select row-gst-rate">${gst}</select></td><td><input type="number" class="invoice-input row-gst-amount" readonly value="${p?p.gst_amount:0}"></td><td><input type="number" class="invoice-input row-total" readonly value="${p?p.total:0}"></td><td style="text-align:center;"><button class="btn-delete-row"><i class="fa-solid fa-trash-can"></i></button></td>`;
    const sel = tr.querySelector('.row-item-select'); const r = tr.querySelector('.row-rate'); const q = tr.querySelector('.row-qty'); const gr = tr.querySelector('.row-gst-rate'); const ga = tr.querySelector('.row-gst-amount'); const tot = tr.querySelector('.row-total');
    sel.onchange = function() { const x = itemsCache.find(i => i.name === this.value); r.value = x ? x.sale_price : 0; calculateRowTaxAndTotals(r, q, gr, ga, tot); };
    r.oninput = () => calculateRowTaxAndTotals(r, q, gr, ga, tot); q.oninput = () => calculateRowTaxAndTotals(r, q, gr, ga, tot); gr.onchange = () => calculateRowTaxAndTotals(r, q, gr, ga, tot);
    tr.querySelector('.btn-delete-row').onclick = function() { tr.remove(); calculateInvoiceGrandTotal(); }; tbody.appendChild(tr);
}
function calculateRowTaxAndTotals(r, q, gr, ga, tot) { const rate = parseFloat(r.value)||0; const qty = parseFloat(q.value)||0; const gst = parseFloat(gr.value)||0; const base = rate * qty; const tax = base * (gst/100); ga.value = tax.toFixed(2); tot.value = (base + tax).toFixed(2); calculateInvoiceGrandTotal(); }
function calculateInvoiceGrandTotal() { let grand = 0; let tax = 0; document.querySelectorAll('#invoice-items-tbody tr').forEach(tr => { tax += parseFloat(tr.querySelector('.row-gst-amount').value)||0; grand += parseFloat(tr.querySelector('.row-total').value)||0; }); document.getElementById('summary-cgst').textContent = currencyFormatter.format(tax/2); document.getElementById('summary-sgst').textContent = currencyFormatter.format(tax/2); document.getElementById('summary-total-tax').textContent = currencyFormatter.format(tax); document.getElementById('invoice-grand-total').textContent = currencyFormatter.format(grand); }
function setupSalesActionHandlers() {
    document.getElementById('btn-add-invoice-row').onclick = () => addInvoiceItemRow();
    
    document.getElementById('btn-view-sales-history').onclick = async function() { 
        document.getElementById('invoice-creation-container').style.display = 'none'; 
        document.getElementById('invoice-history-container').style.display = 'block'; 
        document.getElementById('sales-view-title').textContent = "Sales Invoice History Log"; 
        const res = await fetch('http://localhost:5000/api/sales/history'); 
        const list = await res.json(); 
        const tbody = document.getElementById('sales-history-tbody'); 
        tbody.innerHTML = ''; 
        list.forEach(inv => { 
            const tr = document.createElement('tr'); 
            tbody.appendChild(tr); 

            // 🟢 UPDATED HTML: Added a styled Delete button alongside the Edit Bill element block
            tr.innerHTML = `
                <td><strong>${inv.bill_no}</strong></td>
                <td>${inv.date}</td>
                <td>${inv.party_name}</td>
                <td><strong>${currencyFormatter.format(inv.grand_total)}</strong></td>
                <td>
                    <button class="btn-primary" style="padding:4px 8px; font-size:0.75rem;" onclick="loadInvoiceForEditing(${inv.id})">
                        <i class="fa-solid fa-edit"></i> Edit Bill
                    </button>
                    <button class="btn-danger" style="padding:4px 8px; font-size:0.75rem; background-color:#00a65a; color:white; border:none; border-radius:4px; margin-left:6px; cursor:pointer;" onclick="deleteInvoiceEntry(${inv.id}, '${inv.bill_no}')">
                        <i class="fa-solid fa-trash-can"></i> Delete
                    </button>
                </td>`; 
            tbody.appendChild(tr);
        }); 
    };
    
    document.getElementById('btn-trigger-new-invoice').onclick = () => initSalesView();
    
    document.getElementById('btn-save-invoice').onclick = async function() {
        const invId = document.getElementById('sale-invoice-id').value; 
        let bill = document.getElementById('sale-bill-no').value.trim(); 
        const sel = document.getElementById('sale-customer-select').value; 
        
        if (!bill || !sel) return alert("Fill mandatory header elements.");
        
        let name = sel, 
            phone = document.getElementById('sale-customer-phone').value, 
            address = document.getElementById('sale-customer-address').value;
            
        if (sel === "__NEW__") { 
            name = document.getElementById('sale-new-customer-name').value.trim(); 
            phone = document.getElementById('sale-new-customer-phone').value.trim(); 
            address = document.getElementById('sale-new-customer-address').value.trim(); 
            if (!name) return alert("Provide a customer name."); 
        }
        
        const items = []; 
        let err = false; 
        
        document.querySelectorAll('#invoice-items-tbody tr').forEach(tr => { 
            const n = tr.querySelector('.row-item-select').value; 
            if (!n) {
                err = true; 
            } else { 
                items.push({ 
                    item_name: n, 
                    rate: parseFloat(tr.querySelector('.row-rate').value)||0, 
                    quantity: parseFloat(tr.querySelector('.row-qty').value)||0, 
                    gst_rate: parseFloat(tr.querySelector('.row-gst-rate').value)||0, 
                    gst_amount: parseFloat(tr.querySelector('.row-gst-amount').value)||0, 
                    total: parseFloat(tr.querySelector('.row-total').value)||0 
                }); 
            } 
        }); 

        if (items.length === 0 || err) {
            return alert("Validations failed on row metrics.");
        }
        
        // 🟢 RESTORED ORIGINAL PAYLOAD PROPERTIES
        // This sends the exact data format your backend query is looking for
        const payload = { 
            bill_no: bill, 
            date: document.getElementById('sale-date').value, 
            party_name: name, 
            phone: phone || 'N/A', 
            address: address || 'N/A', 
            total_tax: items.reduce((a, c) => a + c.gst_amount, 0), 
            grand_total: items.reduce((a, c) => a + c.total, 0), 
            items 
        };
        
        const url = invId ? `http://localhost:5000/api/sales/orders/${invId}` : 'http://localhost:5000/api/sales/orders'; 
        
        try {
            const response = await fetch(url, { 
                method: invId ? 'PUT' : 'POST', 
                headers: { 'Content-Type': 'application/json' }, 
                body: JSON.stringify(payload) 
            }); 
            
            if (response.ok) { 
                alert("Invoice complete!"); 
                initSalesView(); 
            } else {
                // Read the exact error text from your backend response
                const errData = await response.json().catch(() => ({}));
                if (errData.error || errData.message) {
                    alert(`⚠️ Server Error: ${errData.error || errData.message}`);
                } else {
                    alert("Conflict saved: Choose unique manual Bill numbers.");
                }
            }
        } catch (netErr) {
            console.error("Network connectivity issue:", netErr);
            alert("❌ Connection Error: Could not reach the backend billing server.");
        }
    };
}

window.loadInvoiceForEditing = async function(id) {
    document.getElementById('invoice-creation-container').style.display='block'; document.getElementById('invoice-history-container').style.display='none'; document.getElementById('sales-view-title').textContent="Modify Invoice Entry Mode"; const res = await fetch(`http://localhost:5000/api/sales/orders/${id}`); const data = await res.json();
    document.getElementById('sale-invoice-id').value = data.order.id; document.getElementById('sale-bill-no').value = data.order.bill_no; document.getElementById('sale-bill-no').readOnly = true; document.getElementById('sale-date').value = data.order.date;
    const pr = await fetch('http://localhost:5000/api/parties'); partiesCache = await pr.json(); populateSalesCustomerDropdown();
    const match = partiesCache.find(p => p.name === data.order.party_name); if (match) { document.getElementById('sale-customer-select').value = data.order.party_name; document.getElementById('sale-customer-phone').value = data.order.phone; document.getElementById('sale-customer-address').value = data.order.address; document.getElementById('new-customer-fields').style.display = 'none'; document.getElementById('existing-customer-display').style.display = 'flex'; } else { document.getElementById('sale-customer-select').value = "__NEW__"; document.getElementById('new-customer-fields').style.display = 'flex'; document.getElementById('existing-customer-display').style.display = 'none'; document.getElementById('sale-new-customer-name').value = data.order.party_name; document.getElementById('sale-new-customer-phone').value = data.order.phone; document.getElementById('sale-new-customer-address').value = data.order.address; }
    const ir = await fetch('http://localhost:5000/api/items'); itemsCache = await ir.json(); document.getElementById('invoice-items-tbody').innerHTML = ''; data.items.forEach(lineItem => addInvoiceItemRow(lineItem)); calculateInvoiceGrandTotal();
};

function setupModalEvents() {
    // ... [Keep your existing item-modal logic here untouched] ...

    // 🟢 FIXED: Look up elements dynamically inside the actions to prevent 'null' binding errors
    const addPartyBtn = document.getElementById('add-party-btn');
    // 🟢 INSIDE YOUR "ADD NEW PARTY" CLICK HANDLER:
if (addPartyBtn) {
    addPartyBtn.onclick = () => {
        // 1. Force close the item/product modal first to clear the screen!
        const itemModal = document.getElementById('item-modal') || document.getElementById('product-modal');
        if (itemModal) {
            itemModal.classList.remove('open');
            itemModal.style.display = 'none';
        }

        // 2. Now open your party modal safely
        const partyModal = document.getElementById('party-modal');
        if (partyModal) {
            const titleEl = partyModal.querySelector('.modal-header h2') || partyModal.querySelector('h3');
            if (titleEl) titleEl.textContent = "Add New Business Party";
            
            document.getElementById('party-form').reset();
            document.getElementById('form-party-id').value = "";
            if (deletePartyBtn) deletePartyBtn.style.display = 'none'; 
            
            partyModal.classList.add('open');
            partyModal.style.display = 'flex'; 
        }
    };
}

// 🟢 LOOK FOR YOUR "ADD NEW ITEM" CLICK HANDLER AND UPDATE IT SIMILARLY:
const addItemBtn = document.getElementById('add-item-line-btn') || document.querySelector('.btn-success');
if (addItemBtn) { // (Change to match your actual Add Item button variable name)
    addItemBtn.onclick = () => {
        // 1. Force close the party modal first to prevent background overlaps!
        const partyModal = document.getElementById('party-modal');
        if (partyModal) {
            partyModal.classList.remove('open');
            partyModal.style.display = 'none';
        }

        // 2. Open your item modal normal logic code here...
        const itemModal = document.getElementById('item-modal') || document.getElementById('product-modal');
        if (itemModal) {
            itemModal.classList.add('open');
            itemModal.style.display = 'flex';
        }
    };
}

}

//async function fetchInventoryItems() { const r = await fetch('http://localhost:5000/api/items'); const list = await r.json(); const tbody = document.getElementById('inventory-tbody'); if(!tbody) return; tbody.innerHTML = ''; list.forEach(i => { const tr = document.createElement('tr'); tr.className='clickable-row'; let badge = i.current_stock <= i.min_required ? `<span class="badge badge-danger">Low Stock</span>` : `<span class="badge badge-success">In Stock</span>`; tr.innerHTML = `<td><strong>${i.name}</strong> <i class="fa-solid fa-pen" style="font-size:0.75rem; color:#aaa; margin-left:5px;"></i></td><td>${i.net_weight} gm</td><td>${currencyFormatter.format(i.purchase_price)}</td><td>${currencyFormatter.format(i.sale_price)}</td><td>${i.current_stock} ${i.unit}</td><td>${badge}</td>`; tr.onclick = () => { document.getElementById('modal-title').textContent = "Edit Product Information"; document.getElementById('form-item-id').value = i.id; document.getElementById('form-item-name').value = i.name; document.getElementById('form-net-weight').value = i.net_weight; document.getElementById('form-unit').value = i.unit; document.getElementById('form-purchase-price').value = i.purchase_price; document.getElementById('form-sale-price').value = i.sale_price; document.getElementById('form-current-stock').value = i.current_stock; document.getElementById('form-min-required').value = i.min_required; document.getElementById('item-modal').classList.add('open'); }; tbody.appendChild(tr); });}
// ==========================================
// 2. LIFECYCLE & DOM LISTENERS
// ==========================================
document.addEventListener("DOMContentLoaded", () => {
    
    // Fetch inventory records on app load
    fetchInventoryItems();

    // Open Modal for "Add New Item"
    const addBtn = document.querySelector('#items-view .btn-primary');
    if (addBtn) {
        addBtn.addEventListener('click', () => {
            document.getElementById('modal-title').textContent = "Add New Product Item";
            document.getElementById('item-form').reset();
            document.getElementById('form-item-id').value = ''; // Clear ID for new entries
            showModal();
        });
    }

    // ==========================================================================
// GLOBAL EXPOSED FUNCTION TO HANDLE INVOICE PURGES
// ==========================================================================
window.deleteInvoiceEntry = async function(id, billNo) {
    // 🔍 Safety confirmation window dialog pop-up before deleting raw records
    if (!confirm(`⚠️ Are you sure you want to permanently delete Bill No: "${billNo}"? This action cannot be undone.`)) {
        return;
    }

    try {
        const response = await fetch(`http://localhost:5000/api/sales/orders/${id}`, {
            method: 'DELETE'
        });

        if (response.ok) {
            alert(`✨ Invoice "${billNo}" deleted successfully!`);
            
            // Refresh history view log list instantly by triggering the view history button click again
            document.getElementById('btn-view-sales-history').click();
            
            // Also refresh your customer reports pane registry if applicable
            if (typeof renderCustomerSalesReport === "function") {
                renderCustomerSalesReport();
            }
        } else {
            const errData = await response.json();
            alert(`❌ Error: ${errData.error || "Could not delete transaction entry from ledger."}`);
        }
    } catch (err) {
        console.error("Network communication issue on data removal:", err);
        alert("Failed to communicate with the billing server.");
    }
};

    // Attach Modal Close Events
    const closeBtn = document.getElementById('close-modal-btn');
    const cancelBtn = document.getElementById('btn-cancel-modal');
    if (closeBtn) closeBtn.addEventListener('click', hideModal);
    if (cancelBtn) cancelBtn.addEventListener('click', hideModal);

    // Form Submission (Intercept Create / Update actions)
    const itemForm = document.getElementById('item-form');
    if (itemForm) {
        itemForm.addEventListener('submit', handleFormSubmission);
    }

    // ==========================================================================
// CORE BUSINESS SYSTEM REGISTRY SYNC
// ==========================================================================

// Run synchronization on startup to pull data from database
refreshBusinessInterface();

const profileTriggerCard = document.getElementById('app-profile-card');
const overlayWindowModal = document.getElementById('profile-modal-overlay');
const closeCrossSymbol = document.getElementById('modal-close-x');
const closeCancelButton = document.getElementById('modal-cancel-btn');
const settingsSubmitForm = document.getElementById('profile-update-form');

if (profileTriggerCard && overlayWindowModal) {
    // Open edit window when the user clicks anywhere on the header card
    profileTriggerCard.onclick = async () => {
    try {
        // 🔍 1. Locate the Home menu link inside your sidebar navigation
        const homeMenuAnchor = document.querySelector('.sidebar-menu a[href="#home"]');
        
        if (homeMenuAnchor) {
            // Find the parent list item (<li>) container element 
            const homeListItem = homeMenuAnchor.closest('.menu-item');
            
            // 🛑 CHECK: If the Home tab layout is NOT marked active, cancel the click immediately
            if (!homeListItem || !homeListItem.classList.contains('active')) {
                console.log("Profile click ignored: Editing is blocked while viewing other panels.");
                return; 
            }
        }

        // 🟢 2. Validation Passed (User is on Home Page) -> Fetch values from your SQLite database
        const response = await fetch('http://localhost:5000/api/profile');
        
        // Handle empty or failed server responses cleanly
        if (!response.ok) {
            console.warn(`Profile API responded with status: ${response.status}`);
            return;
        }
        
        const data = await response.json();
        // Fallback to an empty object if database has no profile record yet
        const profileData = data || {}; 

        // 🛡️ 3. CRASH SHIELD: Verify elements exist in HTML before setting .value
        const nameInput = document.getElementById('modal-input-name');
        const addressInput = document.getElementById('modal-input-address');
        const phoneInput = document.getElementById('input-popup-phone');
        const gstinInput = document.getElementById('modal-input-gstin');

        if (nameInput)    nameInput.value    = profileData.shop_name || '';
        if (addressInput) addressInput.value = profileData.address || '';
        if (phoneInput)   phoneInput.value   = profileData.phone || ''; 
        if (gstinInput)   gstinInput.value   = profileData.gstin || '';
        
        // Show modal overlay view safely if the modal variable exists
        if (typeof overlayWindowModal !== 'undefined' && overlayWindowModal) {
            overlayWindowModal.style.display = 'flex';
        } else {
            const overlayEl = document.getElementById('overlayWindowModal'); // fallback by ID check
            if (overlayEl) overlayEl.style.display = 'flex';
        }

    } catch (err) {
        console.error("⚠️ Caught exception inside profileTriggerCard handler without crashing UI: ", err);
    }
};
}

// ==========================================================================
// ADDED THIS AT THE END: TAB TRACKER TO SHOW/HIDE THE PROFILE CARD CONTAINER
// ==========================================================================
document.querySelectorAll('.sidebar-menu .menu-item a').forEach(sidebarLink => {
    sidebarLink.addEventListener('click', function() {
        const targetHref = this.getAttribute('href'); // Reads '#home', '#items', '#sales', etc.
        
        if (profileTriggerCard) {
            if (targetHref === '#home') {
                profileTriggerCard.style.display = 'block'; // 🟢 Show only on Home dashboard panel
            } else {
                profileTriggerCard.style.display = 'none';  // 🛑 Hide completely on Items, Sales, Parties, Purchase, Reports!
            }
        }
    });
});

// ==========================================================================
// SIDEBAR NAVIGATION VIEWS MANIPULATION LOGIC
// ==========================================================================

function handleTabSwitching(targetTabHash) {
    const profileCardNode = document.getElementById('profileTriggerCard') || document.getElementById('app-profile-card') || document.getElementById('clickable-profile-card');

    if (targetTabHash === '#home' || targetTabHash === 'home') {
        // 🟢 If moving to Home page, display the profile block normally
        if (profileCardNode) profileCardNode.style.display = 'block'; 
    } else {
        // 🛑 If moving to Items, Sales, Parties, Purchase, or Reports, hide it completely!
        if (profileCardNode) profileCardNode.style.display = 'none';
    }
}

// ALTERNATIVE: If your app uses active class checks inside click listeners, 
// copy this simple automation block right into your app.js setup:
document.querySelectorAll('.sidebar-menu .menu-item a').forEach(sidebarLink => {
    sidebarLink.addEventListener('click', function() {
        const targetHref = this.getAttribute('href');
        const profileCardNode = document.getElementById('profileTriggerCard') || document.getElementById('app-profile-card') || document.getElementById('clickable-profile-card');
        
        if (profileCardNode) {
            if (targetHref === '#home') {
                profileCardNode.style.display = 'block'; // Clear view on home page
            } else {
                profileCardNode.style.display = 'none';  // Hidden on everything else
            }
        }
    });
});

// Helper to hide window safely
const hideProfileSettingsWindow = () => { if (overlayWindowModal) overlayWindowModal.style.display = 'none'; };
if (closeCrossSymbol) closeCrossSymbol.onclick = hideProfileSettingsWindow;
if (closeCancelButton) closeCancelButton.onclick = hideProfileSettingsWindow;

// Intercept form dispatch and write back to SQLite data tables
if (settingsSubmitForm) {
    settingsSubmitForm.onsubmit = async (event) => {
        event.preventDefault();

        const inputDataMap = {
            shop_name: document.getElementById('modal-input-name').value.trim(),
            address: document.getElementById('modal-input-address').value.trim(),
            phone: document.getElementById('modal-input-phone').value.trim(),
            gstin: document.getElementById('modal-input-gstin').value.trim()
        };

        try {
            const sendUpdate = await fetch('http://localhost:5000/api/profile/update', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(inputDataMap)
            });

            if (sendUpdate.ok) {
                hideProfileSettingsWindow();
                await refreshBusinessInterface(); // Instantly mirror values to screen text without reloading
            } else {
                alert("Database engine rejected structural formatting update.");
            }
        } catch (netError) {
            console.error("Failed to commit settings configuration block down onto storage path:", netError);
        }
    };
}

// Master execution node to synchronize values across your UI layout fields
async function refreshBusinessInterface() {
    try {
        const response = await fetch('http://localhost:5000/api/profile');
        if (!response.ok) return;

        const liveData = await response.json();
        if (!liveData) return;

        // Sync header components
        const elName = document.getElementById('header-shop-name');
        const elAddr = document.getElementById('header-address');
        const elPhon = document.getElementById('header-phone');
        const elGstn = document.getElementById('header-gstin');

        // Target the dark left sidebar application branding text block dynamically
        const sidebarBrandingElement = document.querySelector('.sidebar h2, .sidebar-header, h1, [class*="Brand"]');

        if (elName) elName.textContent = liveData.shop_name;
        if (sidebarBrandingElement) sidebarBrandingElement.textContent = liveData.shop_name;
        if (elAddr) elAddr.innerHTML = `<i class="fa-solid fa-location-dot" style="color: #718096;"></i> ${liveData.address}`;
        if (elPhon) elPhon.textContent = liveData.phone;
        if (elGstn) elGstn.textContent = liveData.gstin;

    } catch (fetchErr) {
        console.warn("Could not synchronize interface profile strings: ", fetchErr);
    }
}
});

async function fetchDashboardMetrics() {
    // NEW: Fetch and render Company Profile Header Fields data details
    try {
        const profileRes = await fetch('http://localhost:5000/api/company-profile');
        const profile = await profileRes.json();
        if (profile && profile.name) {
            // Write to top display nodes layout elements
            document.getElementById('display-comp-name').textContent = profile.name;
            document.getElementById('display-comp-gstin').textContent = profile.gstin;
            document.getElementById('display-comp-phone').textContent = profile.phone;
            document.getElementById('display-comp-address').textContent = profile.address;

            // Fill input configuration boxes so you can edit it easily later
            if(document.getElementById('cfg-comp-name')) {
                document.getElementById('cfg-comp-name').value = profile.name;
                document.getElementById('cfg-comp-gstin').value = profile.gstin;
                document.getElementById('cfg-comp-phone').value = profile.phone;
                document.getElementById('cfg-comp-address').value = profile.address;
            }
        }
    } catch (err) { console.error("Profile load issue:", err); }
}

    // ... [Keep the rest of your original fetchDashboardMetrics metrics calculation code exactly as is] ...
// Global variable cache to hold low stock data across user interactions
let globalLowStockCache = []; 

async function fetchDashboardMetrics() { 
    try {
        const r = await fetch('http://localhost:5000/api/dashboard/summary'); 
        
        // Safety Break: If backend server responds with an error status code
        if (!r.ok) {
            console.warn(`⚠️ Dashboard API responded with status: ${r.status}`);
            return;
        }

        const d = await r.json(); 
        
        // Save items array payload to global cache memory variables safely
        globalLowStockCache = (d && d.lowStockList) ? d.lowStockList : [];

        // 1. Assign Summary Text Values to Core KPI Cards with fallback metrics
        if(document.querySelector('.card-sales .metric-value')) { 
            // Fallback to 0 if database tables have no entries yet
            const salesNum = d && d.todaySales ? d.todaySales : 0;
            document.querySelector('.card-sales .metric-value').textContent = currencyFormatter.format(salesNum); 
            document.querySelector('.card-sales .metric-subtext').textContent = `${d?.invoiceCount || 0} Invoices generated`; 
        } 
        if(document.querySelector('.card-purchase .metric-value')) { 
            const purchaseNum = d && d.todayPurchases ? d.todayPurchases : 0;
            document.querySelector('.card-purchase .metric-value').textContent = currencyFormatter.format(purchaseNum); 
            document.querySelector('.card-purchase .metric-subtext').textContent = `${d?.purchaseCount || 0} Vouchers registered`; 
        } 
        if(document.querySelector('.card-alert .metric-value')) { 
            document.querySelector('.card-alert .metric-value').textContent = `${d?.lowStockCount || 0} Items`; 
        } 

        // 2. Set Up Click Toggle Action Handler for Low Stock metric card
        const cardTrigger = document.getElementById('trigger-low-stock-view');
        const displayPanel = document.getElementById('low-stock-detail-panel');
        const tbody = document.getElementById('low-stock-tbody-list');
        const closeBtn = document.getElementById('btn-close-low-stock');

        if (cardTrigger && displayPanel && tbody) {
            // Toggle item breakdown view on clicking the card
            cardTrigger.onclick = function() {
                if (displayPanel.style.display === 'block') {
                    displayPanel.style.display = 'none';
                } else {
                    displayPanel.style.display = 'block';
                    renderLowStockTableRows(tbody);
                }
            };

            // Handle click event on the panel "Hide List" button
            if (closeBtn) {
                closeBtn.onclick = function(e) {
                    e.stopPropagation(); // Prevents click bubbling up to parent cards
                    displayPanel.style.display = 'none';
                };
            }
        }
    } catch (error) {
        // If anything fails, print it cleanly to the console instead of turning the screen white
        console.error("❌ Handled script exception inside fetchDashboardMetrics:", error.message);
    }
}

// Helper function to build table data rows dynamically
function renderLowStockTableRows(tbodyContainer) {
    tbodyContainer.innerHTML = ''; // Wipe stale rows clean

    if (globalLowStockCache.length === 0) {
        tbodyContainer.innerHTML = `
            <tr>
                <td colspan="4" style="text-align: center; color: #155724; background-color: #d4edda; font-weight: 600; padding: 20px;">
                    <i class="fa-solid fa-circle-check"></i> Great status tracking! No low stock items flagged inside current parameters database.
                </td>
            </tr>`;
        return;
    }

    globalLowStockCache.forEach(item => {
        const tr = document.createElement('tr');
        tr.style.background = '#fffdfd';
        
        tr.innerHTML = `
            <td><strong style="color: #2c3e50;">${item.name}</strong></td>
            <td style="color: #c0392b; font-weight: 700;">${item.current_stock} ${item.unit || 'PCS'}</td>
            <td style="color: #7f8c8d;">${item.min_required} ${item.unit || 'PCS'}</td>
            <td style="text-align: center;">
                <span class="badge" style="background: #e74c3c; color: white; padding: 4px 8px; border-radius: 4px; font-size: 0.75rem; font-weight: bold; text-transform: uppercase;">
                    Needs Purchase Reorder
                </span>
            </td>
        `;
        tbodyContainer.appendChild(tr);
    });
}

// ==========================================================================
// CENTRAL INTELLIGENCE REPORTING SYSTEM (REPORTS)
// ==========================================================================
function initReportsModule() {
    const btnSales = document.getElementById('btn-toggle-sales-report');
    const btnPurchase = document.getElementById('btn-toggle-purchase-report');
    const secSales = document.getElementById('report-sales-section');
    const secPurchase = document.getElementById('report-purchase-section');
    
    // Target our brand new Excel action trigger element
    const btnDownloadExcel = document.getElementById('btn-download-excel-report');

    if (btnSales && btnPurchase && secSales && secPurchase) {
        btnSales.onclick = function() {
            btnSales.className = "btn-primary"; btnSales.style.background = "#2b6cb0";
            btnPurchase.className = "btn-secondary"; btnPurchase.style.background = "";
            secSales.style.display = "block";
            secPurchase.style.display = "none";
            loadSalesReportData();
        };

        btnPurchase.onclick = function() {
            btnPurchase.className = "btn-primary"; btnPurchase.style.background = "#2b6cb0";
            btnSales.className = "btn-secondary"; btnSales.style.background = "";
            secSales.style.display = "none";
            secPurchase.style.display = "block";
            loadPurchaseReportData();
        };
    }

    // --- 🟢 ADD THE DOWNLOAD PIPELINE HANDLER HERE ---
    if (btnDownloadExcel) {
        btnDownloadExcel.onclick = function() {
            // Check which section is visible to choose the correct export route
            const isSalesActive = (secSales.style.display !== "none");
            const targetEndpoint = isSalesActive ? 'sales' : 'purchases';
            
            btnDownloadExcel.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Exporting...`;
            btnDownloadExcel.style.opacity = "0.7";

            // Open window stream download target location directly
            window.location.href = `http://localhost:5000/api/reports/download/${targetEndpoint}`;

            // Restore visual button presentation state after short timeout delay
            setTimeout(() => {
                btnDownloadExcel.innerHTML = `<i class="fa-solid fa-file-excel"></i> Export Spreadsheet (.xlsx)`;
                btnDownloadExcel.style.opacity = "1";
            }, 2000);
        };
    }

    loadSalesReportData(); // Baseline default loader initialization
}

async function loadSalesReportData() {
    const res = await fetch('http://localhost:5000/api/reports/sales');
    const data = await res.json();
    const tbody = document.getElementById('report-sales-tbody');
    if(!tbody) return;
    tbody.innerHTML = '';

    if (data.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:20px; color:#a0aec0;">No selling operations logged yet.</td></tr>`;
        return;
    }

    data.forEach(row => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${row.date}</td>
            <td><code>${row.bill_no}</code></td>
            <td><strong>${row.party_name}</strong><br><small style="color:#718096;">${row.phone}</small></td>
            <td>${row.item_name || '<em style="color:#cbd5e0;">No items</em>'}</td>
            <td>${currencyFormatter.format(row.rate || 0)}</td>
            <td>${row.quantity || 0}</td>
            <td style="color:#e53e3e;">${currencyFormatter.format(row.gst_amount || 0)} <small>(${row.gst_rate || 0}%)</small></td>
            <td><strong>${currencyFormatter.format(row.item_total || 0)}</strong></td>
        `;
        tbody.appendChild(tr);
    });
}

async function loadPurchaseReportData() {
    const res = await fetch('http://localhost:5000/api/reports/purchase');
    const data = await res.json();
    const tbody = document.getElementById('report-purchase-tbody');
    if(!tbody) return;
    tbody.innerHTML = '';

    if (data.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:20px; color:#a0aec0;">No purchase procurement orders found.</td></tr>`;
        return;
    }

    data.forEach(row => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${row.date}</td>
            <td><code>${row.bill_no}</code></td>
            <td><strong>${row.party_name}</strong></td>
            <td>${row.item_name || '<em style="color:#cbd5e0;">No items</em>'}</td>
            <td>${currencyFormatter.format(row.rate || 0)}</td>
            <td>${row.quantity || 0}</td>
            <td>${currencyFormatter.format(row.taxable_amount || 0)}</td>
            <td style="color:#3182ce;">${currencyFormatter.format(row.item_total - row.taxable_amount)} <small>(${row.gst_rate || 0}%)</small></td>
            <td><strong>${currencyFormatter.format(row.item_total || 0)}</strong></td>
        `;
        tbody.appendChild(tr);
    });
}

// Initialize application listeners upon layout ready state
document.addEventListener('DOMContentLoaded', () => {
    setupNavigation();
    setupModalEvents();
    setupSalesActionHandlers();
    setupPurchaseActionHandlers();
    fetchDashboardMetrics(); // Instantly triggers the header compilation engine

    // NEW: HANDLE MANUAL COMPANY PROFILE DATA SUBMIT
    const profileForm = document.getElementById('company-profile-setup-form');
    if (profileForm) {
        profileForm.onsubmit = async function(e) {
            e.preventDefault();
            
            const payload = {
                name: document.getElementById('cfg-comp-name').value.trim(),
                gstin: document.getElementById('cfg-comp-gstin').value.trim().toUpperCase(),
                phone: document.getElementById('cfg-comp-phone').value.trim(),
                address: document.getElementById('cfg-comp-address').value.trim()
            };

            const res = await fetch('http://localhost:5000/api/company-profile', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (res.ok) {
                alert("Company Profile updated successfully across global header!");
                fetchDashboardMetrics(); // Instantly rewrites values on top of layout screen
            } else {
                alert("Failed to modify profile settings.");
            }
        };
    }
});

// ==========================================
// 3. CORE INVENTORY FUNCTIONS (Your Fetch Logic)
// ==========================================
async function fetchInventoryItems() { 
    try {
        const r = await fetch('http://localhost:5000/api/items'); 
        const list = await r.json(); 
        const tbody = document.getElementById('inventory-tbody'); 
        if(!tbody) return; 
        
        tbody.innerHTML = ''; 
        list.forEach(i => { 
            const tr = document.createElement('tr'); 
            tr.className = 'clickable-row'; 
            
            let badge = i.current_stock <= i.min_required 
                ? `<span class="badge badge-danger" style="background:#fee2e2; color:#dc2626; padding:4px 8px; border-radius:4px; font-size:0.8rem; font-weight:600;"><i class="fa-solid fa-triangle-exclamation"></i> Low Stock</span>` 
                : `<span class="badge badge-success" style="background:#dcfce7; color:#15803d; padding:4px 8px; border-radius:4px; font-size:0.8rem; font-weight:600;">In Stock</span>`;
            
            tr.innerHTML = `
                <td><strong>${i.name}</strong> <i class="fa-solid fa-pen" style="font-size:0.75rem; color:#aaa; margin-left:5px;"></i></td>
                <td>${i.net_weight} gm</td>
                <td>${currencyFormatter.format(i.purchase_price)}</td>
                <td>${currencyFormatter.format(i.sale_price)}</td>
                <td>${i.current_stock} ${i.unit}</td>
                <td>${badge}</td>
                <td style="text-align:center; color:#3b82f6;"><i class="fa-solid fa-chevron-right"></i></td>
            `; 
            
            // Row Click Event: Populate form fields and show modal
            tr.onclick = () => { 
                document.getElementById('modal-title').textContent = "Edit Product Information"; 
                document.getElementById('form-item-id').value = i.id; 
                document.getElementById('form-item-name').value = i.name; 
                document.getElementById('form-net-weight').value = i.net_weight; 
                document.getElementById('form-unit').value = i.unit; 
                document.getElementById('form-purchase-price').value = i.purchase_price; 
                document.getElementById('form-sale-price').value = i.sale_price; 
                document.getElementById('form-current-stock').value = i.current_stock; 
                document.getElementById('form-min-required').value = i.min_required; 
                
                // 🟢 LINK THE ITEM ATTRIBUTES FOR THE DELETE HANDLER Engine
                const delBtn = document.getElementById('btn-delete-inventory-item');
                if (delBtn) {
                    delBtn.onclick = () => window.deleteInventoryItem(i.id, i.name);
                }

                showModal(); 
            }; 
            tbody.appendChild(tr); 
        });
    } catch (err) {
        console.error("Failed to fetch product stocks:", err);
    }
}
// ==========================================================================
// EXPOSED ACTION ROUTE TO PURGE AN INVENTORY RECORD FROM SQLITE
// ==========================================================================
window.deleteInventoryItem = async function(id, itemName) {
    if (!confirm(`⚠️ Are you sure you want to permanently delete "${itemName}" from your product inventory?\nThis action cannot be undone.`)) {
        return;
    }

    try {
        const response = await fetch(`http://localhost:5000/api/items/${id}`, {
            method: 'DELETE'
        });

        if (response.ok) {
            alert(`✨ "${itemName}" has been removed successfully from inventory!`);
            
            // Close the editing popup window frame
            if (typeof hideModal === "function") {
                hideModal();
            } else {
                // If your app uses a display toggle variable style:
                document.getElementById('product-modal-container').style.display = 'none';
            }
            
            // Automatically refresh the table view dynamically
            fetchInventoryItems();
        } else {
            const errData = await response.json().catch(() => ({}));
            alert(`❌ Error: ${errData.error || "Could not delete item record."}`);
        }
    } catch (err) {
        console.error("Network connection issue:", err);
        alert("Failed to communicate with inventory management server.");
    }
};

// ==========================================
// 4. MODAL INTERACTIONS & FORM PROCESSING
// ==========================================
function showModal() {
    const modal = document.getElementById('item-modal');
    modal.classList.add('open');
    modal.style.display = 'flex'; 
}

function hideModal() {
    const modal = document.getElementById('item-modal');
    modal.classList.remove('open');
    modal.style.display = 'none';
}

async function handleFormSubmission(event) {
    event.preventDefault();

    const id = document.getElementById('form-item-id').value;
    const payload = {
        name: document.getElementById('form-item-name').value.trim(),
        net_weight: parseFloat(document.getElementById('form-net-weight').value) || 0,
        unit: document.getElementById('form-unit').value.trim() || 'PCS',
        purchase_price: parseFloat(document.getElementById('form-purchase-price').value) || 0,
        sale_price: parseFloat(document.getElementById('form-sale-price').value) || 0,
        current_stock: parseInt(document.getElementById('form-current-stock').value) || 0,
        min_required: parseInt(document.getElementById('form-min-required').value) || 0
    };

    try {
        let response;
        if (id) {
            // Edit Mode: Send data updates to matching endpoint ID
            response = await fetch(`http://localhost:5000/api/items/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
        } else {
            // Creation Mode: Post raw parameters to collection route
            response = await fetch('http://localhost:5000/api/items', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
        }

        if (response.ok) {
            hideModal();
            fetchInventoryItems(); // Instantly update view
        } else {
            alert("Error sending record payload data.");
        }
    } catch (error) {
        console.error("Network sync exception caught:", error);
    }
}

function updateDashboardCounter(itemsList) {
    const criticalItems = itemsList.filter(i => i.current_stock <= i.min_required).length;
    const alertValueNode = document.querySelector('.card-alert .metric-value');
    if(alertValueNode) {
        alertValueNode.textContent = `${criticalItems} Items`;
    }
}

// Automatically checks profile records when the screen initializes
document.addEventListener("DOMContentLoaded", () => {
    checkBusinessProfile();
});




function saveBusinessProfile() {
    const profileData = {
        company_name: document.getElementById('setup-comp-name').value.trim(),
        address: document.getElementById('setup-comp-address').value.trim(),
        phone: document.getElementById('setup-comp-phone').value.trim(),
        gstin: document.getElementById('setup-comp-gstin').value.trim()
    };

    if (!profileData.company_name || !profileData.address) {
        alert("Please enter at least your Business Name and Address configuration options.");
        return;
    }

    fetch('http://localhost:5000/api/business-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profileData)
    })
    .then(res => res.json())
    .then(result => {
        if (result.success) {
            updateProfileDOM(profileData);
            document.getElementById('profile-setup-modal').style.display = 'none'; // Dismiss popup
        }
    })
    .catch(err => alert("Error committing records to server database properties. Check local server."));
}

function updateProfileDOM(data) {
    // Updates the Sidebar brand name display context frame
    const sidebarTitle = document.querySelector('.sidebar h2') || document.querySelector('.sidebar .brand-title');
    if (sidebarTitle) sidebarTitle.textContent = data.company_name;

    // Updates your newly made Main View Layout Container Card
    const mainTitle = document.getElementById('display-comp-name');
    const mainAddress = document.getElementById('display-comp-address');
    const mainPhone = document.getElementById('display-comp-phone');
    const mainGstin = document.getElementById('display-comp-gstin');

    if (mainTitle) mainTitle.textContent = data.company_name;
    if (mainAddress) mainAddress.innerHTML = `<i class="fa-solid fa-location-dot"></i> ${data.address}`;
    if (mainPhone) mainPhone.textContent = data.phone || 'N/A';
    if (mainGstin) mainGstin.textContent = data.gstin || 'URD';
}

// ===================================================
// ADDED FOR BUSINESS PROFILE IDENTITY MANAGEMENT
// ===================================================

function checkBusinessProfile() {
    fetch('http://localhost:5000/api/business-profile')
        .then(res => res.json())
        .then(data => {
            const modal = document.getElementById('profile-setup-modal');
            const dashboard = document.getElementById('main-dashboard');

            if (data && data.company_name) {
                updateProfileDOM(data);
                if (modal) modal.style.setProperty('display', 'none', 'important');
                
                // 🟢 CHANGE THIS LINE: Force it to layout as a clean flex row container
                if (dashboard) dashboard.style.display = 'flex'; 
            } else {
                if (dashboard) dashboard.style.display = 'none';
                if (modal) modal.style.setProperty('display', 'flex', 'important');
            }
        })
        .catch(err => console.error("Offline sync error:", err));
}

function saveBusinessProfile(event) {
    if (event) event.preventDefault();
    // ... your input value reading and validation checks stay here ...

    fetch('http://localhost:5000/api/business-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profileData)
    })
    .then(res => res.json())
    .then(result => {
        if (result.success) {
            updateProfileDOM(profileData);
            document.getElementById('profile-setup-modal').style.setProperty('display', 'none', 'important');
            
            // 🟢 CHANGE THIS LINE AS WELL:
            document.getElementById('main-dashboard').style.display = 'flex';
        }
    })
    .catch(err => alert("Could not save profile details."));
}

function updateProfileDOM(data) {
    const sidebarTitle = document.querySelector('.sidebar h2') || document.querySelector('.sidebar-logo h2');
    if (sidebarTitle) sidebarTitle.textContent = data.company_name;

    const mainTitle = document.getElementById('display-comp-name');
    const mainAddress = document.getElementById('display-comp-address');
    const mainPhone = document.getElementById('display-comp-phone');
    const mainGstin = document.getElementById('display-comp-gstin');

    if (mainTitle) mainTitle.textContent = data.company_name;
    if (mainAddress) mainAddress.innerHTML = `<i class="fa-solid fa-location-dot"></i> ${data.address}`;
    if (mainPhone) mainPhone.textContent = data.phone || 'N/A';
    if (mainGstin) mainGstin.textContent = data.gstin || 'URD';
}

const invoiceFormElement = document.getElementById('sales-invoice-form');
// ==========================================================================
// DIRECT CLICK INTERCEPTOR FOR COMPLETE & SAVE BILL BUTTON
// ==========================================================================
function setupInvoiceSaveButtonHook() {
    // 🔍 1. Dynamically target your green save button by its text content or icon
    const saveBillBtn = Array.from(document.querySelectorAll('button')).find(btn => 
        btn.textContent.includes('Complete & Save Bill') || 
        btn.id === 'complete-save-bill-btn' || 
        btn.classList.contains('btn-success')
    );

    if (!saveBillBtn) {
        console.error("Critical Error: Could not locate the 'Complete & Save Bill' button on the screen matrix.");
        return;
    }

    // Bind the save process directly to the button's click behavior
    saveBillBtn.onclick = async function(e) {
        e.preventDefault();
        console.log("🚀 Save button clicked! Starting data compilation sequence...");

        // 🔍 2. Locate invoice product item entry lines
        // This selector maps to standard inputs inside table rows
        const itemRows = document.querySelectorAll('tr, .item-row-metrics, #invoice-items-tbody tr');
        let validItemsList = [];
        let totalTaxAccumulator = 0;
        let grandTotalAccumulator = 0;

        itemRows.forEach(row => {
            const itemSelect = row.querySelector('.product-select, .item-select, select');
            const qtyInput = row.querySelector('.quantity-input, .item-qty, input[type="number"]');
            const priceInput = row.querySelector('.price-input, .item-rate, input[placeholder="0"], input[style*="width: 100%"]');
            const gstSelect = row.querySelector('.item-gst, select:nth-of-type(2)');
            const totalInput = row.querySelector('.item-total, input[readonly]');

            if (itemSelect && itemSelect.value && qtyInput && parseFloat(qtyInput.value) > 0) {
                const qty = parseFloat(qtyInput.value);
                const rate = priceInput ? parseFloat(priceInput.value || 0) : 0;
                
                const gstText = gstSelect ? gstSelect.value : '0%';
                const gstPercent = parseFloat(gstText.replace('%', '')) || 0;
                const gstAmount = (rate * qty) * (gstPercent / 100);
                const rowTotal = totalInput ? parseFloat(totalInput.value) : (rate * qty) + gstAmount;

                totalTaxAccumulator += gstAmount;
                grandTotalAccumulator += rowTotal;

                validItemsList.push({
                    item_name: itemSelect.value, 
                    rate: rate,
                    qty: qty,                    
                    gst_rate: gstText,
                    gst_amount: gstAmount,
                    total: rowTotal
                });
            }
        });

        // 🛑 Stop here if the item grid table rows are completely empty
        if (validItemsList.length === 0) {
            alert("⚠️ Cannot save invoice:\nPlease add at least one product item with a valid quantity to the table rows.");
            return; 
        }

        // 🔍 3. Scrape and collect input header fields dynamically
        const billNoInput = document.querySelector('input[placeholder="e.g., 1111"]') || document.getElementById('invoice-number-input');
        const billDateInput = document.querySelector('input[type="date"]') || document.getElementById('invoice-date-input');
        const customerSelect = document.querySelector('select[style*="width"]') || document.getElementById('customer-name-field');

        const invoicePayload = {
            bill_no: billNoInput ? billNoInput.value.trim() : 'MANUAL_' + Date.now(),
            date: billDateInput && billDateInput.value ? billDateInput.value : '2026-06-19',
            party_name: customerSelect ? customerSelect.value : 'Walk-in Customer',
            phone: '',
            address: '',
            total_tax: totalTaxAccumulator,
            grand_total: grandTotalAccumulator,
            items: validItemsList
        };

        if (!invoicePayload.bill_no || invoicePayload.party_name === '-- Choose Customer --') {
            alert("⚠️ Validation Failure:\nPlease fill out the Invoice Bill Number and select a valid customer profile before executing.");
            return;
        }

        // 🔍 4. Post the payload straight into your updated backend
        try {
            const response = await fetch('http://localhost:5000/api/sales/orders', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(invoicePayload)
            });

            if (response.ok) {
                alert("✨ Invoice compiled and saved successfully to database tables!");
                location.reload(); // Hard reset the view interface window state tracking variables cleanly
            } else {
                const errorResult = await response.json();
                alert(`Backend Error Rejection: ${errorResult.error || 'The server rejected this dataset scheme configuration.'}`);
            }
        } catch (err) {
            console.error("Networking communication infrastructure failure:", err);
            alert("Connection error: Could not process invoice storage. Verify your Node.js backend server console logs.");
        }
    };
}

// 🟢 CALL THE HOOK AUTOMATICALLY ON LOADING
document.addEventListener('DOMContentLoaded', setupInvoiceSaveButtonHook);
if (document.readyState === "complete" || document.readyState === "interactive") {
    setupInvoiceSaveButtonHook();
}
