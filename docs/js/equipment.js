// ============================================
// EQUIPMENT.JS - Equipment management and multi-item borrowing
// ============================================

let allEquipment = [];
let allCategories = [];
let allBorrowers = [];
let equipmentToDelete = null;
let lastReceiptData = null;
let borrowItemCount = 0;

const STORAGE_LOCATIONS = [
  'Main Storage',
  'Gym Storage',
  'Library',
  'Science Lab',
  'Computer Lab',
  'AV Room',
  'Maintenance Room',
  'Sports Storage',
  'Classroom'
];

document.addEventListener('DOMContentLoaded', () => {
  if (!document.getElementById('page-equipment')) return;
  loadCategories();
  loadLocationFilter();
  loadEquipment();
});

async function loadCategories() {
  try {
    const res = await fetch(`${API_URL}/categories`, { headers: getAuthHeaders() });
    const data = await res.json();
    if (data.success) {
      allCategories = data.data;
      const categorySelect = document.getElementById('equipment-category');
      const categoryFilter = document.getElementById('equipment-category-filter');
      if (categorySelect) {
        categorySelect.innerHTML = allCategories.map(c => `<option value="${escapeHtml(c._id)}">${escapeHtml(c.category_name)}</option>`).join('');
      }
      if (categoryFilter) {
        categoryFilter.innerHTML = '<option value="all">All Categories</option>' +
          allCategories.map(c => `<option value="${escapeHtml(c._id)}">${escapeHtml(c.category_name)}</option>`).join('');
      }
    }
  } catch (err) {
    console.error('Load categories error:', err);
  }
}

function loadLocationFilter() {
  const locationFilter = document.getElementById('equipment-location-filter');
  const locationSelect = document.getElementById('equipment-location');

  if (locationFilter) {
    locationFilter.innerHTML = '<option value="all">All Locations</option>' +
      STORAGE_LOCATIONS.map(loc => `<option value="${escapeHtml(loc)}">${escapeHtml(loc)}</option>`).join('');
  }

  if (locationSelect && locationSelect.options.length <= 1) {
    locationSelect.innerHTML = '<option value="">-- Select Location --</option>' +
      STORAGE_LOCATIONS.map(loc => `<option value="${escapeHtml(loc)}">${escapeHtml(loc)}</option>`).join('');
  }
}

async function loadEquipment() {
  try {
    const res = await fetch(`${API_URL}/equipment`, { headers: getAuthHeaders() });
    const data = await res.json();
    if (data.success) {
      allEquipment = data.data;
      console.log('Equipment loaded:', allEquipment.length, 'items');
      renderEquipment();
    }
  } catch (err) {
    console.error('Load equipment error:', err);
  }
}

function renderEquipment() {
  const search = document.getElementById('equipment-search')?.value.toLowerCase() || '';
  const categoryFilter = document.getElementById('equipment-category-filter')?.value || 'all';
  const locationFilter = document.getElementById('equipment-location-filter')?.value || 'all';
  const viewFilter = document.getElementById('equipment-view-filter')?.value || 'all';

  let filtered = allEquipment.filter(item => {
    const matchesSearch = item.name.toLowerCase().includes(search);
    const matchesCategory = categoryFilter === 'all' || item.category_id?._id === categoryFilter || item.category_id === categoryFilter;
    const matchesLocation = locationFilter === 'all' || item.storage_location === locationFilter;
    let matchesView = true;
    if (viewFilter === 'available') matchesView = item.available_quantity > 0;
    if (viewFilter === 'borrowed') matchesView = item.available_quantity < item.total_quantity;
    return matchesSearch && matchesCategory && matchesLocation && matchesView;
  });

  const grid = document.getElementById('equipment-grid');

  if (grid) {
    grid.innerHTML = filtered.map(item => {
      const isOutOfStock = item.available_quantity === 0;
      const availabilityText = isOutOfStock ? 'Out of Stock' : `${item.available_quantity}/${item.total_quantity} Available`;
      const borrowBtn = isOutOfStock
        ? `<button class="btn btn-small" style="flex:1;background:#ffeaed;color:#c13d50;border-color:#f8d3d9;cursor:not-allowed" disabled>Out of Stock</button>`
        : `<button class="btn btn-primary btn-small" style="flex:1" onclick="event.stopPropagation();openBorrowForm('${escapeHtml(String(item._id))}')">Borrow</button>`;
      return `
      <div class="equipment-card" onclick="viewEquipmentDetails('${escapeHtml(String(item._id))}')">
        <img src="${escapeHtml(item.image_url) || 'download.png'}" alt="${escapeHtml(item.name)}" onerror="this.src='download.png'">
        <h4 style="text-align:center;margin:10px 0 5px;">${escapeHtml(item.name)}</h4>
        <p style="text-align:center;color:#718096;font-size:13px;margin:0 0 10px;">${escapeHtml(item.storage_location) || 'No location'}</p>
        <span class="badge ${item.available_quantity > 0 ? 'badge-active' : 'status-rejected'}" style="display:inline-block;width:100%;text-align:center;">
          ${availabilityText}
        </span>
        <div style="display:flex;gap:8px;margin-top:10px">
          ${borrowBtn}
          ${isAdmin() ? `<button class="btn btn-small" style="color:#c13d50;background:#ffeaed;border-color:#f8d3d9"
            onclick="event.stopPropagation();openDeleteModal('${escapeHtml(String(item._id))}', '${escapeHtml(item.name)}')">🗑️</button>` : ''}
        </div>
      </div>
    `}).join('');
  }
}

function openDeleteModal(equipmentId, equipmentName) {
  equipmentToDelete = equipmentId;
  document.getElementById('delete-confirm-message').textContent = `Are you sure you want to delete "${escapeHtml(equipmentName)}"? This action cannot be undone.`;
  openModal('delete-confirm-modal');
}

function closeDeleteModal() {
  equipmentToDelete = null;
  closeModal('delete-confirm-modal');
}

async function confirmDelete() {
  if (!equipmentToDelete) return;

  try {
    const res = await fetch(`${API_URL}/equipment/${equipmentToDelete}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    const data = await res.json();
    if (data.success) {
      showToast('Equipment deleted successfully!');
      loadEquipment();
    } else {
      showToast(data.message || 'Failed to delete equipment', 'error');
    }
  } catch (err) {
    console.error('Delete equipment error:', err);
    showToast('Error deleting equipment', 'error');
  }
  closeDeleteModal();
}

function openAddEquipment() {
  document.getElementById('equipment-form-title').textContent = 'Add New Equipment';
  document.getElementById('equipment-form').reset();
  document.getElementById('equipment-record-id').value = '';
  openModal('equipment-form-modal');
}

async function saveEquipment(event) {
  event.preventDefault();
  const id = document.getElementById('equipment-record-id').value;
  const totalQty = parseInt(document.getElementById('equipment-total').value);

  const equipmentData = {
    category_id: document.getElementById('equipment-category').value,
    name: document.getElementById('equipment-name').value,
    total_quantity: totalQty,
    storage_location: document.getElementById('equipment-location').value,
    condition_status: document.getElementById('equipment-condition').value,
    image_url: document.getElementById('equipment-image-url').value || ''
  };

  if (id) {
    const existing = allEquipment.find(e => e._id === id);
    if (existing) {
      const borrowed = existing.total_quantity - existing.available_quantity;
      equipmentData.available_quantity = Math.max(0, totalQty - borrowed);
    } else {
      equipmentData.available_quantity = totalQty;
    }
  } else {
    equipmentData.available_quantity = totalQty;
  }

  try {
    const url = id ? `${API_URL}/equipment/${id}` : `${API_URL}/equipment`;
    const method = id ? 'PUT' : 'POST';
    const res = await fetch(url, {
      method,
      headers: getAuthHeaders(),
      body: JSON.stringify(equipmentData)
    });
    const data = await res.json();
    if (data.success) {
      showToast(id ? 'Equipment updated!' : 'Equipment added!');
      closeModal('equipment-form-modal');
      loadEquipment();
    } else {
      showToast(data.message || 'Error saving equipment', 'error');
    }
  } catch (err) {
    console.error('Save equipment error:', err);
    showToast('Error saving equipment', 'error');
  }
}

function viewEquipmentDetails(id) {
  const item = allEquipment.find(e => e._id === id);
  if (!item) return;
  const body = document.getElementById('equipment-details-body');
  if (body) {
    body.innerHTML = `
      <p><strong>Name:</strong> ${escapeHtml(item.name)}</p>
      <p><strong>Serial Number:</strong> ${escapeHtml(item.serial_number) || 'N/A'}</p>
      <p><strong>Specifications:</strong> ${escapeHtml(item.specifications) || 'N/A'}</p>
      <p><strong>Location:</strong> ${escapeHtml(item.storage_location) || 'N/A'}</p>
      <p><strong>Status:</strong> ${escapeHtml(item.operational_status) || 'N/A'}</p>
      <p><strong>Available:</strong> ${item.available_quantity}/${item.total_quantity}</p>
      ${isAdmin() ? `<div style="margin-top:20px;display:flex;gap:10px">
        <button class="btn btn-primary" style="flex:1" onclick="closeModal('equipment-details-modal');editEquipment('${escapeHtml(String(item._id))}')">✏️ Edit Equipment</button>
      </div>` : ''}
    `;
    openModal('equipment-details-modal');
  }
}

function editEquipment(id) {
  const item = allEquipment.find(e => e._id === id);
  if (!item) return;
  document.getElementById('equipment-form-title').textContent = 'Edit Equipment';
  document.getElementById('equipment-record-id').value = item._id;
  document.getElementById('equipment-category').value = item.category_id?._id || item.category_id || '';
  document.getElementById('equipment-name').value = item.name || '';
  document.getElementById('equipment-total').value = item.total_quantity || 0;
  document.getElementById('equipment-location').value = item.storage_location || '';
  document.getElementById('equipment-condition').value = item.condition_status || 'Good';
  document.getElementById('equipment-image-url').value = item.image_url || '';
  openModal('equipment-form-modal');
}

// ============================================
// MULTI-ITEM BORROWING FORM
// ============================================

async function loadBorrowers() {
  try {
    const res = await fetch(`${API_URL}/users`, { headers: getAuthHeaders() });
    const data = await res.json();
    if (data.success) {
      allBorrowers = data.data.filter(u => {
        const isBorrower = u.user_type === 'student' || u.user_type === 'teacher';
        const userStatus = u.status || u.account_status || u.user_status || 'Active';
        const isActive = String(userStatus).toLowerCase() === 'active';
        return isBorrower && isActive;
      });
      console.log('Loaded borrowers:', allBorrowers.length, allBorrowers);
    }
  } catch (err) {
    console.error('Load borrowers error:', err);
  }
}

async function openBorrowForm(initialEquipmentId) {
  console.log('Opening borrow form for equipment ID:', initialEquipmentId);

  if (allBorrowers.length === 0) {
    await loadBorrowers();
  }

  // Populate borrower dropdown
  const select = document.getElementById('borrower-select');
  if (select) {
    select.innerHTML = '<option value="">-- Choose a borrower --</option>' +
      allBorrowers.map(u => `<option value="${escapeHtml(u._id)}">${escapeHtml(u.first_name)} ${u.middle_name ? escapeHtml(u.middle_name) + ' ' : ''}${escapeHtml(u.last_name)} (${escapeHtml(u.student_id_number)})</option>`).join('');
  }

  // Clear borrower info
  document.getElementById('borrow-name').value = '';
  document.getElementById('borrow-idnumber').value = '';
  document.getElementById('borrow-type').value = '';
  document.getElementById('borrow-department').value = '';
  document.getElementById('borrow-email').value = '';
  document.getElementById('borrow-contact').value = '';
  document.getElementById('borrow-user-id').value = '';

  // Set dates
  document.getElementById('borrow-date').value = new Date().toISOString().split('T')[0];
  const returnDate = new Date();
  returnDate.setDate(returnDate.getDate() + 3);
  document.getElementById('borrow-return-date').value = returnDate.toISOString().split('T')[0];

  // Clear purpose and notes
  document.getElementById('borrow-purpose').value = '';
  document.getElementById('borrow-notes').value = '';

  // Initialize multi-item rows
  borrowItemCount = 0;
  const container = document.getElementById('borrow-items-container');
  container.innerHTML = '';

  // Add first item row (pre-filled with clicked equipment if provided)
  addBorrowItemRow(initialEquipmentId);

  openModal('borrow-form-modal');
}

function addBorrowItemRow(preSelectedEquipmentId) {
  borrowItemCount++;
  const container = document.getElementById('borrow-items-container');
  const rowId = `borrow-item-row-${borrowItemCount}`;

  console.log('Adding borrow item row. preSelectedEquipmentId:', preSelectedEquipmentId);

  // Build equipment options
  let equipmentOptions = '<option value="">-- Select Equipment --</option>';
  allEquipment.forEach(item => {
    const itemId = String(item._id);
    const selected = preSelectedEquipmentId && itemId === String(preSelectedEquipmentId) ? 'selected' : '';
    const disabled = item.available_quantity <= 0 ? 'disabled' : '';
    const availableText = item.available_quantity <= 0 ? ' (Out of Stock)' : ` (${item.available_quantity} available)`;
    equipmentOptions += `<option value="${escapeHtml(itemId)}" data-available="${item.available_quantity}" data-name="${escapeHtml(item.name)}" ${selected} ${disabled}>${escapeHtml(item.name)}${availableText}</option>`;
  });

  const rowHtml = `
    <div class="borrow-item-row" id="${rowId}" data-row-id="${borrowItemCount}">
      <!-- Equipment Select -->
      <div>
        <div class="item-number">Item #${borrowItemCount}</div>
        <select id="borrow-equipment-${borrowItemCount}" onchange="updateAvailableHint(${borrowItemCount})" required>
          ${equipmentOptions}
        </select>
        <div class="available-hint" id="borrow-available-hint-${borrowItemCount}"></div>
      </div>
      <!-- Quantity -->
      <div>
        <label class="field-label">Quantity *</label>
        <input type="number" id="borrow-quantity-${borrowItemCount}" min="1" value="1" required onchange="validateQuantity(${borrowItemCount})">
      </div>
      <!-- Condition -->
      <div>
        <label class="field-label">Condition *</label>
        <select id="borrow-condition-${borrowItemCount}" required>
          <option value="Good" selected>Good</option>
          <option value="Fair">Fair</option>
          <option value="Needs Repair">Needs Repair</option>
        </select>
      </div>
      <!-- Remove Button -->
      <div>
        <button type="button" class="remove-item-btn" id="remove-btn-${borrowItemCount}" onclick="removeBorrowItemRow('${rowId}')" title="Remove item">✕</button>
      </div>
    </div>
  `;

  container.insertAdjacentHTML('beforeend', rowHtml);

  // Update available hint for pre-selected item
  if (preSelectedEquipmentId) {
    updateAvailableHint(borrowItemCount);
  }

  // Update remove button visibility (minimum 1 item)
  updateRemoveButtonVisibility();
}

function removeBorrowItemRow(rowId) {
  const row = document.getElementById(rowId);
  if (row) {
    row.remove();
  }
  updateRemoveButtonVisibility();
  renumberItems();
}

function updateRemoveButtonVisibility() {
  const rows = document.querySelectorAll('.borrow-item-row');
  rows.forEach(row => {
    const rowId = row.getAttribute('data-row-id');
    const btn = document.getElementById(`remove-btn-${rowId}`);
    if (btn) {
      btn.disabled = rows.length <= 1;
      btn.style.opacity = rows.length <= 1 ? '0.4' : '1';
      btn.style.cursor = rows.length <= 1 ? 'not-allowed' : 'pointer';
    }
  });
}

function renumberItems() {
  const rows = document.querySelectorAll('.borrow-item-row');
  rows.forEach((row, index) => {
    const numEl = row.querySelector('.item-number');
    if (numEl) {
      numEl.textContent = `Item #${index + 1}`;
    }
  });
}

function updateAvailableHint(rowNum) {
  const select = document.getElementById(`borrow-equipment-${rowNum}`);
  const hint = document.getElementById(`borrow-available-hint-${rowNum}`);
  if (!select || !hint) return;

  const selectedOption = select.options[select.selectedIndex];
  if (selectedOption && selectedOption.value) {
    const available = selectedOption.getAttribute('data-available');
    hint.textContent = `Available: ${available}`;
    hint.style.color = parseInt(available) > 0 ? '#13845b' : '#c13d50';
  } else {
    hint.textContent = '';
  }
}

function validateQuantity(rowNum) {
  const hiddenInput = document.getElementById(`borrow-equipment-${rowNum}`);
  const qtyInput = document.getElementById(`borrow-quantity-${rowNum}`);
  if (!hiddenInput || !qtyInput) return;

  const selectedId = hiddenInput.value;
  if (selectedId) {
    const selectedItem = allEquipment.find(e => String(e._id) === selectedId);
    if (selectedItem) {
      const available = selectedItem.available_quantity || 0;
      const qty = parseInt(qtyInput.value) || 0;
      if (qty > available) {
        qtyInput.value = Math.max(1, available);
        showToast(`Quantity adjusted to maximum available (${available})`, 'error');
      }
      if (qty < 1) {
        qtyInput.value = 1;
      }
    }
  }
}

function fillBorrowerFromSelect() {
  const userId = document.getElementById('borrower-select').value;
  if (!userId) {
    document.getElementById('borrow-name').value = '';
    document.getElementById('borrow-idnumber').value = '';
    document.getElementById('borrow-type').value = '';
    document.getElementById('borrow-department').value = '';
    document.getElementById('borrow-email').value = '';
    document.getElementById('borrow-contact').value = '';
    document.getElementById('borrow-user-id').value = '';
    return;
  }

  const user = allBorrowers.find(u => u._id === userId);
  if (!user) return;

  document.getElementById('borrow-name').value = `${user.first_name} ${user.middle_name ? user.middle_name + ' ' : ''}${user.last_name}`;
  document.getElementById('borrow-idnumber').value = user.student_id_number || '';
  document.getElementById('borrow-type').value = user.user_type;
  document.getElementById('borrow-department').value = user.department;
  document.getElementById('borrow-email').value = user.email;
  document.getElementById('borrow-contact').value = user.contact_number;
  document.getElementById('borrow-user-id').value = user._id;
}

async function submitBorrowRequest(event) {
  event.preventDefault();

  const submitBtn = document.querySelector('#borrow-form-modal button[type="submit"]');
  if (submitBtn && submitBtn.disabled) return;
  if (submitBtn) submitBtn.disabled = true;

  const userId = document.getElementById('borrow-user-id').value;

  if (!userId) {
    showToast('Please select a borrower from the dropdown.', 'error');
    if (submitBtn) submitBtn.disabled = false;
    return;
  }

  // Collect all borrow items
  const itemRows = document.querySelectorAll('.borrow-item-row');
  const items = [];
  const errors = [];

  itemRows.forEach((row, index) => {
    const rowNum = row.getAttribute('data-row-id');
    const equipmentInput = document.getElementById(`borrow-equipment-${rowNum}`);
    const quantityInput = document.getElementById(`borrow-quantity-${rowNum}`);
    const conditionSelect = document.getElementById(`borrow-condition-${rowNum}`);

    if (!equipmentInput || !equipmentInput.value) {
      errors.push(`Item #${index + 1}: Please select an equipment.`);
      return;
    }

    // Look up the equipment from allEquipment array using the hidden input value
    const selectedItem = allEquipment.find(e => String(e._id) === equipmentInput.value);
    if (!selectedItem) {
      errors.push(`Item #${index + 1}: Selected equipment not found. Please select again.`);
      return;
    }

    const available = selectedItem.available_quantity || 0;
    const qty = parseInt(quantityInput.value) || 0;

    if (qty < 1) {
      errors.push(`Item #${index + 1}: Quantity must be at least 1.`);
      return;
    }

    if (qty > available) {
      errors.push(`Item #${index + 1}: Only ${available} item(s) available for "${selectedItem.name}".`);
      return;
    }

    // Check for duplicate equipment selections
    const existingItem = items.find(i => i.equipment_id === equipmentInput.value);
    if (existingItem) {
      errors.push(`Item #${index + 1}: "${selectedItem.name}" is already selected. Please combine the quantities.`);
      return;
    }

    items.push({
      equipment_id: equipmentInput.value,
      equipment_name: selectedItem.name,
      quantity: qty,
      borrow_condition: conditionSelect ? conditionSelect.value : 'Good'
    });
  });

  if (errors.length > 0) {
    showToast(errors.join(' \n '), 'error');
    if (submitBtn) submitBtn.disabled = false;
    return;
  }

  if (items.length === 0) {
    showToast('Please add at least one item to borrow.', 'error');
    if (submitBtn) submitBtn.disabled = false;
    return;
  }

  const returnDateInput = document.getElementById('borrow-return-date').value;

  const borrowData = {
    user_id: userId,
    borrower_name: document.getElementById('borrow-name').value,
    borrower_id_number: document.getElementById('borrow-idnumber').value,
    purpose: document.getElementById('borrow-purpose').value,
    checkout_date: new Date().toISOString(),
    expected_return_date: new Date(returnDateInput + 'T00:00:00').toISOString(),
    notes: document.getElementById('borrow-notes').value,
    items: items
  };

  console.log('Sending borrow request:', JSON.stringify(borrowData, null, 2));

  try {
    const res = await fetch(`${API_URL}/transactions`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(borrowData)
    });

    console.log('Response status:', res.status, res.statusText);

    let data;
    try {
      data = await res.json();
    } catch (parseErr) {
      console.error('Failed to parse response JSON:', parseErr);
      const text = await res.text();
      console.error('Raw response:', text);
      showToast('Server returned an invalid response. Please restart the server and try again.', 'error');
      if (submitBtn) submitBtn.disabled = false;
      return;
    }

    console.log('Response data:', data);

    if (data.success) {
      const currentUser = JSON.parse(localStorage.getItem('currentUser'));
      lastReceiptData = {
        batchId: data.data?.batch_id || data.data?._id || 'N/A',
        borrowerName: borrowData.borrower_name,
        borrowerId: borrowData.borrower_id_number,
        userType: document.getElementById('borrow-type').value,
        department: document.getElementById('borrow-department').value,
        email: document.getElementById('borrow-email').value,
        contact: document.getElementById('borrow-contact').value,
        items: items,
        purpose: borrowData.purpose,
        borrowDate: document.getElementById('borrow-date').value,
        returnDate: returnDateInput,
        notes: borrowData.notes,
        operator: `${currentUser?.first_name || ''} ${currentUser?.last_name || ''}`.trim() || 'Admin'
      };

      showReceiptModal();
      closeModal('borrow-form-modal');
      loadEquipment();
    } else {
      showToast(data.message || 'Error saving transaction', 'error');
    }
    if (submitBtn) submitBtn.disabled = false;
  } catch (err) {
    console.error('Submit borrow error:', err);
    showToast('Error submitting request: ' + err.message, 'error');
    if (submitBtn) submitBtn.disabled = false;
  }
}

function showReceiptModal() {
  if (!lastReceiptData) return;

  // Build items list HTML with condition
  const itemsHtml = lastReceiptData.items.map(item => `
    <div class="receipt-item">
      <span><strong>${escapeHtml(item.equipment_name)}</strong> <span style="color:#718096;font-size:11px;">(${escapeHtml(item.borrow_condition)})</span></span>
      <span>Qty: ${item.quantity}</span>
    </div>
  `).join('');

  const receiptHtml = `
    <div style="border:2px solid #1765df;padding:25px;border-radius:12px;background:#fff">
      <div style="text-align:center;border-bottom:2px solid #e5ebf3;padding-bottom:15px;margin-bottom:20px">
        <h2 style="margin:0;color:#1765df;font-size:20px">School Inventory System</h2>
        <p style="margin:5px 0 0;color:#718096;font-size:12px">Equipment Borrowing Receipt</p>
        <p style="margin:3px 0 0;color:#718096;font-size:11px">Batch: ${escapeHtml(String(lastReceiptData.batchId).slice(-12).toUpperCase())}</p>
      </div>

      <div style="margin-bottom:15px">
        <p style="margin:3px 0;font-size:12px;color:#40536d"><strong>Date Issued:</strong> ${new Date().toLocaleString()}</p>
        <p style="margin:3px 0;font-size:12px;color:#40536d"><strong>Issued By:</strong> ${escapeHtml(lastReceiptData.operator)}</p>
      </div>

      <div style="background:#f5f8fc;padding:15px;border-radius:8px;margin-bottom:15px">
        <h4 style="margin:0 0 10px;color:#1b3150;font-size:14px">Borrower Information</h4>
        <p style="margin:3px 0;font-size:12px;color:#40536d"><strong>Name:</strong> ${escapeHtml(lastReceiptData.borrowerName)}</p>
        <p style="margin:3px 0;font-size:12px;color:#40536d"><strong>ID Number:</strong> ${escapeHtml(lastReceiptData.borrowerId)}</p>
        <p style="margin:3px 0;font-size:12px;color:#40536d"><strong>Type:</strong> ${escapeHtml(lastReceiptData.userType)}</p>
        <p style="margin:3px 0;font-size:12px;color:#40536d"><strong>Department:</strong> ${escapeHtml(lastReceiptData.department)}</p>
        <p style="margin:3px 0;font-size:12px;color:#40536d"><strong>Contact:</strong> ${escapeHtml(lastReceiptData.contact)}</p>
      </div>

      <div style="background:#f5f8fc;padding:15px;border-radius:8px;margin-bottom:15px">
        <h4 style="margin:0 0 10px;color:#1b3150;font-size:14px">Equipment Borrowed (${lastReceiptData.items.length} item${lastReceiptData.items.length > 1 ? 's' : ''})</h4>
        <div class="receipt-item-list">
          ${itemsHtml}
        </div>
        <p style="margin:8px 0 0;font-size:12px;color:#40536d"><strong>Purpose:</strong> ${escapeHtml(lastReceiptData.purpose)}</p>
        <p style="margin:3px 0;font-size:12px;color:#40536d"><strong>Date Borrowed:</strong> ${escapeHtml(lastReceiptData.borrowDate)}</p>
        <p style="margin:3px 0;font-size:12px;color:#40536d"><strong>Return Deadline:</strong> ${escapeHtml(lastReceiptData.returnDate)}</p>
        ${lastReceiptData.notes ? `<p style="margin:3px 0;font-size:12px;color:#40536d"><strong>Notes:</strong> ${escapeHtml(lastReceiptData.notes)}</p>` : ''}
      </div>

      <div style="border-top:2px dashed #e5ebf3;padding-top:15px;margin-top:15px;text-align:center">
        <p style="margin:0;font-size:11px;color:#718096">Please bring this receipt when returning the equipment.</p>
        <p style="margin:5px 0 0;font-size:11px;color:#c13d50;font-weight:600">Late returns will incur a penalty of PHP 50 + PHP 50 per day overdue.</p>
      </div>
    </div>
  `;

  document.getElementById('receipt-content').innerHTML = receiptHtml;
  openModal('receipt-modal');
}

function printReceipt() {
  const receiptContent = document.getElementById('receipt-content').innerHTML;
  const printWindow = window.open('', '_blank');
  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Borrowing Receipt</title>
      <style>
        body { font-family: Arial, sans-serif; padding: 20px; }
        .receipt-item { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid #eef2f7; font-size: 12px; }
        .receipt-item:last-child { border-bottom: none; }
        @media print { body { padding: 0; } }
      </style>
    </head>
    <body>${receiptContent}</body>
    </html>
  `);
  printWindow.document.close();
  printWindow.focus();
  setTimeout(() => {
    printWindow.print();
  }, 250);
}
