const express = require('express');
const router = express.Router();
const Transaction = require('../models/Transaction');
const Equipment = require('../models/Equipment');
const { authMiddleware } = require('../middleware/authMiddleware');
const crypto = require('crypto');

router.use(authMiddleware);

// Helper to safely update equipment stock
async function safeStockUpdate(equipmentId, changeQty) {
  const equipment = await Equipment.findById(equipmentId);
  if (!equipment) return null;

  let newAvailable = equipment.available_quantity + changeQty;
  newAvailable = Math.max(0, Math.min(newAvailable, equipment.total_quantity));

  if (equipment.available_quantity !== newAvailable) {
    equipment.available_quantity = newAvailable;
    await equipment.save();
    console.log(`Safe stock update: ${equipment.name} ${changeQty > 0 ? '+' : ''}${changeQty} -> ${newAvailable}/${equipment.total_quantity}`);
  }
  return equipment;
}

// GET all transactions (borrowing history)
router.get('/', async (req, res) => {
  try {
    const transactions = await Transaction.find()
      .populate('user_id', 'first_name last_name')
      .populate('equipment_id', 'name')
      .sort({ createdAt: -1 });
    res.json({ success: true, data: transactions });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET pending requests
router.get('/requests/pending', async (req, res) => {
  try {
    const requests = await Transaction.find({ status: 'Pending' })
      .populate('user_id', 'first_name last_name')
      .populate('equipment_id', 'name')
      .sort({ createdAt: -1 });
    res.json({ success: true, data: requests });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET transactions by batch ID
router.get('/batch/:batchId', async (req, res) => {
  try {
    const transactions = await Transaction.find({ batch_id: req.params.batchId })
      .populate('user_id', 'first_name last_name')
      .populate('equipment_id', 'name');
    res.json({ success: true, data: transactions });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST check and update overdue transactions
router.post('/check-overdue', async (req, res) => {
  try {
    const Penalty = require('../models/Penalty');
    const now = new Date();
    const BASE_PENALTY = 50;
    const PENALTY_PER_DAY = 50;

    const overdueTransactions = await Transaction.find({
      status: 'Borrowed',
      expected_return_date: { $exists: true, $ne: null, $lt: now }
    }).populate('user_id', 'first_name last_name')
      .populate('equipment_id', 'name');

    let updatedCount = 0;
    let penaltyCount = 0;

    for (const txn of overdueTransactions) {
      txn.status = 'Overdue';
      await txn.save();
      updatedCount++;

      const user = txn.user_id;
      const userName = user ? `${user.first_name} ${user.last_name}` : 'Unknown';

      const msPerDay = 24 * 60 * 60 * 1000;
      const daysOverdue = Math.floor((now - new Date(txn.expected_return_date)) / msPerDay) + 1;
      const amountDue = BASE_PENALTY + (PENALTY_PER_DAY * (daysOverdue - 1));

      const existing = await Penalty.findOne({
        transaction_id: txn._id,
        reason: 'Late return',
        payment_status: 'Pending'
      });

      if (!existing) {
        await Penalty.create({
          transaction_id: txn._id,
          user_id: user ? user._id : null,
          user_name: userName,
          amount_due: amountDue,
          reason: 'Late return',
          payment_status: 'Pending',
          date_notified: new Date(),
          recorded_by: req.user.userId
        });
        penaltyCount++;
      } else if (existing.amount_due !== amountDue) {
        existing.amount_due = amountDue;
        await existing.save();
      }
    }

    res.json({
      success: true,
      message: `${updatedCount} transaction(s) marked overdue. ${penaltyCount} new penalty(s) created.`,
      overdueCount: updatedCount
    });
  } catch (err) {
    console.error('Check overdue error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST sync equipment stock (recalculate from transactions)
router.post('/sync-stock', async (req, res) => {
  try {
    const allEquipment = await Equipment.find();

    let fixedCount = 0;
    for (const equipment of allEquipment) {
      const equipIdStr = equipment._id.toString();

      const activeTxns = await Transaction.find({
        status: { $in: ['Borrowed', 'Overdue'] }
      });

      let borrowedQuantity = 0;
      for (const txn of activeTxns) {
        const txnEquipId = txn.equipment_id ? txn.equipment_id.toString() : null;
        if (txnEquipId === equipIdStr) {
          borrowedQuantity += (parseInt(txn.quantity) || 0);
        }
      }

      const correctAvailable = equipment.total_quantity - borrowedQuantity;

      console.log(`Sync ${equipment.name}: total=${equipment.total_quantity}, borrowedQty=${borrowedQuantity}, currentAvailable=${equipment.available_quantity}, correctAvailable=${correctAvailable}`);

      if (equipment.available_quantity !== correctAvailable) {
        equipment.available_quantity = correctAvailable;
        await equipment.save();
        fixedCount++;
        console.log(`  -> FIXED to ${correctAvailable}`);
      }
    }

    res.json({
      success: true,
      message: `${fixedCount} equipment item(s) stock synced.`,
      fixedCount
    });
  } catch (err) {
    console.error('Sync stock error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST create borrowing request (supports single or multiple items)
router.post('/', async (req, res) => {
  try {
    console.log('=== POST /transactions ===');
    console.log('Raw body:', JSON.stringify(req.body, null, 2));

    const items = req.body.items;
    const isMultiItem = Array.isArray(items) && items.length > 0;

    if (isMultiItem) {
      // ===================== MULTI-ITEM BORROWING =====================
      const batchId = 'BATCH-' + crypto.randomBytes(4).toString('hex').toUpperCase();
      const createdTransactions = [];
      const errors = [];

      // Validate all items first before creating any transactions
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const qty = parseInt(item.quantity) || 0;

        console.log(`Validating item ${i + 1}:`, { equipment_id: item.equipment_id, equipment_name: item.equipment_name, quantity: qty, borrow_condition: item.borrow_condition });

        if (!item.equipment_id) {
          errors.push(`Item #${i + 1}: Equipment ID is missing.`);
          continue;
        }

        const equipment = await Equipment.findById(item.equipment_id);

        if (!equipment) {
          errors.push(`Item #${i + 1}: Equipment "${item.equipment_name || item.equipment_id}" not found in database.`);
          console.log(`ERROR: Equipment not found for ID: ${item.equipment_id}`);
          continue;
        }
        if (equipment.available_quantity < qty) {
          errors.push(`Item #${i + 1}: Only ${equipment.available_quantity} item(s) available for "${equipment.name}". Cannot borrow ${qty}.`);
        }
      }

      if (errors.length > 0) {
        console.log('Validation errors:', errors);
        return res.status(400).json({ success: false, message: errors.join(' \n ') });
      }

      // Create a transaction for each item
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const qty = parseInt(item.quantity) || 0;

        const transactionData = {
          batch_id: batchId,
          user_id: req.body.user_id,
          equipment_id: item.equipment_id,
          borrower_name: req.body.borrower_name,
          borrower_id_number: req.body.borrower_id_number,
          equipment_name: item.equipment_name,
          quantity: qty,
          purpose: req.body.purpose,
          checkout_date: req.body.checkout_date,
          expected_return_date: req.body.expected_return_date,
          borrow_condition: item.borrow_condition || 'Good',
          notes: req.body.notes || '',
          status: 'Borrowed',
          processed_by: req.user.userId
        };

        console.log(`Creating transaction ${i + 1}:`, transactionData);

        const transaction = new Transaction(transactionData);
        await transaction.save();
        createdTransactions.push(transaction);

        if (qty > 0) {
          await safeStockUpdate(item.equipment_id, -qty);
        }
      }

      console.log(`Multi-item borrowing created: ${createdTransactions.length} transactions with batch ${batchId}`);
      console.log('=== POST complete ===');

      return res.status(201).json({
        success: true,
        data: {
          batch_id: batchId,
          transactions: createdTransactions
        }
      });
    } else {
      // ===================== SINGLE ITEM BORROWING (original) =====================
      const qty = parseInt(req.body.quantity) || 0;
      console.log('Parsed qty:', qty);

      const equipment = await Equipment.findById(req.body.equipment_id);
      console.log('Equipment found:', equipment?.name, '| Available before:', equipment?.available_quantity);

      if (!equipment) {
        return res.status(404).json({ success: false, message: 'Equipment not found' });
      }
      if (equipment.available_quantity < qty) {
        return res.status(400).json({
          success: false,
          message: `Only ${equipment.available_quantity} item(s) available. Cannot borrow ${qty}.`
        });
      }

      const transactionData = { ...req.body, quantity: qty, borrow_condition: req.body.borrow_condition || 'Good', processed_by: req.user.userId };
      const transaction = new Transaction(transactionData);
      await transaction.save();
      console.log('Transaction saved with quantity:', transaction.quantity);

      if (req.body.status === 'Borrowed' && qty > 0) {
        await safeStockUpdate(req.body.equipment_id, -qty);
      }

      console.log('=== POST complete ===');
      res.status(201).json({ success: true, data: transaction });
    }
  } catch (err) {
    console.error('POST /transactions ERROR:', err);
    res.status(400).json({ success: false, message: err.message });
  }
});

// PUT approve/reject/update transaction
router.put('/:id', async (req, res) => {
  try {
    console.log('=== PUT /transactions/:id called ===');
    console.log('Transaction ID:', req.params.id);
    console.log('Request body:', req.body);

    const oldTransaction = await Transaction.findById(req.params.id);
    if (!oldTransaction) {
      return res.status(404).json({ success: false, message: 'Transaction not found' });
    }

    const oldStatus = oldTransaction.status;
    const newStatus = req.body.status;

    console.log('Status change:', oldStatus, '->', newStatus);
    console.log('Equipment ID:', oldTransaction.equipment_id);
    console.log('Quantity:', oldTransaction.quantity);

    const updateData = { ...req.body };
    if (newStatus === 'Returned') {
      updateData.processed_by = req.user.userId;
    }

    const transaction = await Transaction.findByIdAndUpdate(req.params.id, updateData, { new: true });

    const wasReturned = oldStatus === 'Borrowed' || oldStatus === 'Overdue';
    if (newStatus === 'Returned' && wasReturned) {
      console.log('Restoring stock for returned item...');

      if (!oldTransaction.equipment_id) {
        console.log('ERROR: equipment_id is missing!');
      } else if (!oldTransaction.quantity) {
        console.log('ERROR: quantity is missing!');
      } else {
        await safeStockUpdate(oldTransaction.equipment_id, oldTransaction.quantity);
      }
    }

    console.log('=== PUT complete ===');
    res.json({ success: true, data: transaction });
  } catch (err) {
    console.error('PUT /transactions ERROR:', err);
    res.status(400).json({ success: false, message: err.message });
  }
});

module.exports = router;
