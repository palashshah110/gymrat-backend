const { getMasterConnection } = require('../services/tenantDbManager');
const tenantSchema = require('./schemas/tenantSchema');

let TenantModel = null;

async function getTenantModel() {
  if (TenantModel) return TenantModel;

  const masterConnection = await getMasterConnection();

  if (!masterConnection.models.Tenant) {
    TenantModel = masterConnection.model('Tenant', tenantSchema);
  } else {
    TenantModel = masterConnection.models.Tenant;
  }

  return TenantModel;
}

module.exports = { getTenantModel };
