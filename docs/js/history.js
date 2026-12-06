// ============================================
// HISTORY.JS - Borrowing history with multi-item support and date search
// ============================================

let allTransactions = [];
let expandedBatches = new Set();

document.addEventListener('DOMContentLoaded', () => {
  if (!document.getElementById('page-history')) return;
  loadHistory();
});

async function loadHistory() {
  try {
    // Auto-check for overdue transactions before loading history
    await fetch(`${API_URL}/transactions/check-overdue`, {
      method: 'POST',
      headers: getAuthHeaders()
    });

    const res = await fetch(`${API_URL}/transactions`, { headers: getAuthHeaders() });
    const data = await res.json();
    if (data.success) {
      allTransactions = data.data;
      renderHistory();
    }
  } catch (err) {
    console.error('Load history error:', err);
  }
}

// Group transactions by batch_id (multi-item borrowings)
function groupTransactionsByBatch(transactions) {
  const batches = {};
  const singles = [];

  transactions.forEach(t => {
    if (t.batch_id) {
      if (!batches[t.batch_id]) {
        batches[t.batch_id] = {
          batch_id: t.batch_id,
          borrower_name: t.borrower_name,
          borrower_id_number: t.borrower_id_number,
          user_id: t.user_id,
          checkout_date: t.checkout_date,
          expected_return_date: t.expected_return_date,
          actual_return_date: t.actual_return_date,
          status: t.status,
          purpose: t.purpose,
          notes: t.notes,
          items: []
        };
      }
      batches[t.batch_id].items.push(t);
    } else {
      singles.push(t);
    }
  });

  return { batches, singles };
}

// Convert a date string to a searchable readable format (e.g. "Dec 1, 2024")
function getReadableDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
}

// Get full month name version too (e.g. "December 1, 2024")
function getFullReadableDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
}

// Check if a search term matches any date field of a transaction
function searchMatchesDates(t, search) {
  const searchLower = search.toLowerCase().trim();
  if (!searchLower) return true;

  // Get all readable date formats for this transaction
  const dateFields = [
    getReadableDate(t.checkout_date),
    getFullReadableDate(t.checkout_date),
    getReadableDate(t.expected_return_date),
    getFullReadableDate(t.expected_return_date),
    getReadableDate(t.actual_return_date),
    getFullReadableDate(t.actual_return_date)
  ];

  // Also include raw ISO date parts (e.g. "2024-12-01")
  if (t.checkout_date) dateFields.push(t.checkout_date.split('T')[0]);
  if (t.expected_return_date) dateFields.push(t.expected_return_date.split('T')[0]);
  if (t.actual_return_date) dateFields.push(t.actual_return_date.split('T')[0]);

  return dateFields.some(dateStr => dateStr.toLowerCase().includes(searchLower));
}

// Check if a search term matches any date field of a batch
function searchMatchesBatchDates(batch, search) {
  const searchLower = search.toLowerCase().trim();
  if (!searchLower) return true;

  const dateFields = [
    getReadableDate(batch.checkout_date),
    getFullReadableDate(batch.checkout_date),
    getReadableDate(batch.expected_return_date),
    getFullReadableDate(batch.expected_return_date),
    getReadableDate(batch.actual_return_date),
    getFullReadableDate(batch.actual_return_date)
  ];

  if (batch.checkout_date) dateFields.push(batch.checkout_date.split('T')[0]);
  if (batch.expected_return_date) dateFields.push(batch.expected_return_date.split('T')[0]);
  if (batch.actual_return_date) dateFields.push(batch.actual_return_date.split('T')[0]);

  return dateFields.some(dateStr => dateStr.toLowerCase().includes(searchLower));
}

function renderHistory() {
  const search = document.getElementById('history-search')?.value.toLowerCase().trim() || '';
  const statusFilter = document.getElementById('history-status-filter')?.value || 'all';

  let filtered = allTransactions.filter(t => {
    const matchesSearch = t.borrower_name.toLowerCase().includes(search) ||
      t.equipment_name.toLowerCase().includes(search) ||
      searchMatchesDates(t, search);
    const matchesStatus = statusFilter === 'all' || t.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  // Group by batch for display
  const { batches, singles } = groupTransactionsByBatch(filtered);

  const tbody = document.getElementById('history-body');
  if (tbody) {
    let html = '';

    // Render batch groupings first
    Object.values(batches).forEach(batch => {
      // Check if batch matches search (for batch-level fields like borrower + dates)
      const batchMatchesSearch = batch.borrower_name.toLowerCase().includes(search) ||
        searchMatchesBatchDates(batch, search);
      if (!batchMatchesSearch) return;

      const isExpanded = expandedBatches.has(batch.batch_id);
      const totalItems = batch.items.length;
      const totalQty = batch.items.reduce((sum, item) => sum + (item.quantity || 0), 0);
      const canReturn = batch.status === 'Borrowed' || batch.status === 'Overdue';

      // Main batch row
      html += `
        <tr style="background:#f8fbff;cursor:pointer;" onclick="toggleBatchExpand('${batch.batch_id}')">
          <td>
            <span style="font-weight:600;">${escapeHtml(batch.borrower_name)}</span>
            <span style="display:inline-block;margin-left:6px;padding:2px 8px;background:#1765df;color:#fff;border-radius:10px;font-size:10px;font-weight:600;">${totalItems} items</span>
          </td>
          <td>${escapeHtml(batch.borrower_id_number)}</td>
          <td style="color:#718096;font-style:italic;">Multiple items (${totalQty} total)</td>
          <td>${totalQty}</td>
          <td>${formatDate(batch.checkout_date)}</td>
          <td>${formatDate(batch.expected_return_date)}</td>
          <td>${formatDate(batch.actual_return_date) || '<span style="color:#999">-</span>'}</td>
          <td>${getStatusBadge(batch.status)}</td>
          <td>
            ${canReturn ? `<button class="btn btn-small" style="background:#e5f7ef;color:#13845b;border-color:#cceedd" onclick="event.stopPropagation();returnBatch('${batch.batch_id}', '${escapeHtml(batch.borrower_name)}')">↩️ Return All</button>` : '-'}
          </td>
        </tr>
      `;

      // Expanded detail rows
      if (isExpanded) {
        batch.items.forEach(item => {
          html += `
            <tr style="background:#fff;">
              <td colspan="3" style="padding-left:40px;">
                <span style="color:#1765df;font-size:16px;margin-right:6px;">└</span>
                <strong>${escapeHtml(item.equipment_name)}</strong>
                <span style="color:#718096;font-size:11px;margin-left:8px;">(Qty: ${item.quantity}${item.borrow_condition ? ', Condition: ' + item.borrow_condition : ''})</span>
              </td>
              <td>${item.quantity}</td>
              <td colspan="2"></td>
              <td>${formatDate(item.actual_return_date) || '<span style="color:#999">-</span>'}</td>
              <td>${getStatusBadge(item.status)}</td>
              <td></td>
            </tr>
          `;
        });
      }
    });

    // Render single-item transactions
    singles.forEach(t => {
      const isBorrowed = t.status === 'Borrowed' || t.status === 'Overdue';
      const returnBtn = isBorrowed ? `<button class="btn btn-small" style="background:#e5f7ef;color:#13845b;border-color:#cceedd" onclick="returnItem('${escapeHtml(t._id)}', '${escapeHtml(t.borrower_name)}', '${escapeHtml(t.equipment_name)}')">↩️ Return</button>` : '-';
      html += `
        <tr>
          <td>${escapeHtml(t.borrower_name)}</td>
          <td>${escapeHtml(t.borrower_id_number)}</td>
          <td>${escapeHtml(t.equipment_name)}</td>
          <td>${t.quantity}</td>
          <td>${formatDate(t.checkout_date)}</td>
          <td>${formatDate(t.expected_return_date)}</td>
          <td>${formatDate(t.actual_return_date) || '<span style="color:#999">-</span>'}</td>
          <td>${getStatusBadge(t.status)}</td>
          <td>${returnBtn}</td>
        </tr>
      `;
    });

    if (html === '') {
      html = '<tr><td colspan="9" style="text-align:center">No borrowing history found.</td></tr>';
    }

    tbody.innerHTML = html;
  }
}

function toggleBatchExpand(batchId) {
  if (expandedBatches.has(batchId)) {
    expandedBatches.delete(batchId);
  } else {
    expandedBatches.add(batchId);
  }
  renderHistory();
}

// Return modal state
let transactionToReturn = null;
let batchToReturn = null;

function returnItem(transactionId, borrowerName, equipmentName) {
  transactionToReturn = transactionId;
  batchToReturn = null;
  const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  document.getElementById('return-confirm-message').innerHTML = `
    <p style="margin:8px 0"><strong>Borrower:</strong> ${escapeHtml(borrowerName)}</p>
    <p style="margin:8px 0"><strong>Equipment:</strong> ${escapeHtml(equipmentName)}</p>
    <p style="margin:8px 0"><strong>Return Date:</strong> ${today}</p>
    <p style="margin:12px 0 0;font-size:12px;color:#718096">Click Confirm Return to mark this item as returned.</p>
  `;
  openModal('return-confirm-modal');
}

function returnBatch(batchId, borrowerName) {
  batchToReturn = batchId;
  transactionToReturn = null;
  const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  document.getElementById('return-confirm-message').innerHTML = `
    <p style="margin:8px 0"><strong>Borrower:</strong> ${escapeHtml(borrowerName)}</p>
    <p style="margin:8px 0"><strong>Batch ID:</strong> ${escapeHtml(batchId)}</p>
    <p style="margin:8px 0"><strong>Return Date:</strong> ${today}</p>
    <p style="margin:12px 0 0;font-size:12px;color:#718096">Click Confirm Return to mark ALL items in this batch as returned.</p>
  `;
  openModal('return-confirm-modal');
}

function closeReturnModal() {
  transactionToReturn = null;
  batchToReturn = null;
  closeModal('return-confirm-modal');
}

async function confirmReturn() {
  if (!transactionToReturn && !batchToReturn) return;

  try {
    if (transactionToReturn) {
      // Return single item
      const res = await fetch(`${API_URL}/transactions/${transactionToReturn}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          status: 'Returned',
          actual_return_date: new Date()
        })
      });
      const data = await res.json();
      if (data.success) {
        showToast('Item returned successfully!');
        loadHistory();
      } else {
        showToast(data.message || 'Failed to return item', 'error');
      }
    } else if (batchToReturn) {
      // Return all items in batch
      const { batches } = groupTransactionsByBatch(allTransactions);
      const batch = batches[batchToReturn];

      if (!batch) {
        showToast('Batch not found.', 'error');
        closeReturnModal();
        return;
      }

      let successCount = 0;
      let failCount = 0;

      for (const item of batch.items) {
        const res = await fetch(`${API_URL}/transactions/${item._id}`, {
          method: 'PUT',
          headers: getAuthHeaders(),
          body: JSON.stringify({
            status: 'Returned',
            actual_return_date: new Date()
          })
        });
        const data = await res.json();
        if (data.success) {
          successCount++;
        } else {
          failCount++;
        }
      }

      if (failCount === 0) {
        showToast(`All ${successCount} item(s) returned successfully!`);
      } else {
        showToast(`${successCount} returned, ${failCount} failed.`, 'error');
      }
      loadHistory();
    }
  } catch (err) {
    console.error('Return error:', err);
    showToast('Error returning item(s)', 'error');
  }
  closeReturnModal();
}
