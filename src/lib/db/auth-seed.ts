import type { db } from "./index";
import { permissions } from "./schema/permissions";
import { rolePermissions } from "./schema/role-permissions";
import { roles } from "./schema/roles";

type DatabaseTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const roleSeeds = [
  { roleKey: "admin", displayName: "Administrator", isSystemRole: true },
  { roleKey: "customer", displayName: "Customer", isSystemRole: true },
  { roleKey: "superadmin", displayName: "Superadministrator", isSystemRole: true },
  { roleKey: "billing_officer", displayName: "Billing Officer", isSystemRole: false },
  { roleKey: "meter_reader", displayName: "Meter Reader", isSystemRole: false },
  { roleKey: "director", displayName: "Director", isSystemRole: false },
] as const;

const permissionSeeds = [
  { permissionKey: "customers.read", displayName: "Read Customers", module: "customers" },
  { permissionKey: "customers.manage", displayName: "Manage Customers", module: "customers" },
  { permissionKey: "invitations.create_customer", displayName: "Invite Customer Users", module: "invitations" },
  { permissionKey: "readings.submit", displayName: "Submit Meter Readings", module: "meter_readings" },
  { permissionKey: "readings.correct", displayName: "Correct Meter Readings", module: "meter_readings" },
  { permissionKey: "payments.record", displayName: "Record Payments", module: "payments" },
  { permissionKey: "meters.read", displayName: "Read Meters", module: "meters" },
  { permissionKey: "meters.manage", displayName: "Manage Meters", module: "meters" },
] as const;

export async function seedAuthenticationReferenceData(
  transaction: DatabaseTransaction,
): Promise<void> {
  await transaction.insert(roles).values([...roleSeeds]).onConflictDoNothing();
  await transaction
    .insert(permissions)
    .values([...permissionSeeds])
    .onConflictDoNothing();

  const roleRows = await transaction
    .select({ id: roles.id, roleKey: roles.roleKey })
    .from(roles);
  const permissionRows = await transaction
    .select({ id: permissions.id, permissionKey: permissions.permissionKey })
    .from(permissions);

  const roleIds = new Map(roleRows.map((row) => [row.roleKey, row.id]));
  const permissionIds = new Map(
    permissionRows.map((row) => [row.permissionKey, row.id]),
  );
  const requiredRoleKeys = roleSeeds.map((role) => role.roleKey);
  const requiredPermissionKeys = permissionSeeds.map(
    (permission) => permission.permissionKey,
  );

  if (
    requiredRoleKeys.some((key) => !roleIds.has(key)) ||
    requiredPermissionKeys.some((key) => !permissionIds.has(key))
  ) {
    throw new Error("Authentication role or permission lookup failed.");
  }

  const permissionFor = (key: (typeof permissionSeeds)[number]["permissionKey"]) =>
    permissionIds.get(key)!;
  const roleFor = (key: (typeof roleSeeds)[number]["roleKey"]) =>
    roleIds.get(key)!;

  await transaction
    .insert(rolePermissions)
    .values([
      { roleId: roleFor("admin"), permissionId: permissionFor("customers.read") },
      { roleId: roleFor("superadmin"), permissionId: permissionFor("customers.read") },
      { roleId: roleFor("billing_officer"), permissionId: permissionFor("customers.read") },
      { roleId: roleFor("meter_reader"), permissionId: permissionFor("customers.read") },
      { roleId: roleFor("admin"), permissionId: permissionFor("meters.read") },
      { roleId: roleFor("superadmin"), permissionId: permissionFor("meters.read") },
      { roleId: roleFor("billing_officer"), permissionId: permissionFor("meters.read") },
      { roleId: roleFor("meter_reader"), permissionId: permissionFor("meters.read") },
      { roleId: roleFor("admin"), permissionId: permissionFor("customers.manage") },
      { roleId: roleFor("superadmin"), permissionId: permissionFor("customers.manage") },
      { roleId: roleFor("superadmin"), permissionId: permissionFor("meters.manage") },
      { roleId: roleFor("admin"), permissionId: permissionFor("meters.manage") },
      { roleId: roleFor("admin"), permissionId: permissionFor("readings.submit") },
      { roleId: roleFor("superadmin"), permissionId: permissionFor("readings.submit") },
      { roleId: roleFor("billing_officer"), permissionId: permissionFor("readings.submit") },
      { roleId: roleFor("meter_reader"), permissionId: permissionFor("readings.submit") },
      { roleId: roleFor("admin"), permissionId: permissionFor("readings.correct") },
      { roleId: roleFor("superadmin"), permissionId: permissionFor("readings.correct") },
      { roleId: roleFor("admin"), permissionId: permissionFor("payments.record") },
      { roleId: roleFor("superadmin"), permissionId: permissionFor("payments.record") },
      { roleId: roleFor("director"), permissionId: permissionFor("payments.record") },
    ])
    .onConflictDoNothing();
}
