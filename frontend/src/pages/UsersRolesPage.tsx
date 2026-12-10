import { StatusBadge } from "../components/StatusBadge";
import { ListToolbar } from "../components/ListToolbar";
import { toast, uiConfirm } from "../lib/ui";
import { PageSkeleton } from "../components/PageSkeleton";
import { ActionIconButton } from "../components/ActionIconButton";
import { RecordsPagination, useRecordsPagination } from "../components/RecordsPagination";

import {

  useEffect,

  useMemo,

  useState,

} from "react";



import { api, getApiErrorMessage } from "../api/client";



import "./UsersRolesPage.css";



type TabType = "USERS" | "ROLES";



type Role = {

  id: string;

  code: string;

  name: string;

};



type Permission = {

  id: string;

  code: string;

  name: string;

};



type PortalUser = {

  id: string;

  fullName: string;

  email: string;

  userType: string;

  isActive: boolean;

  isSuperAdmin?: boolean;

  lastLoginAt?: string | null;

  failedLoginAttempts?: number;

  lockoutUntil?: string | null;

  isLocked?: boolean;

  roles?: string[];

};



type UserForm = {

  id?: string;

  fullName: string;

  email: string;

  userType: string;

  roleCodes: string[];

  password: string;

  isActive: boolean;

  isSuperAdmin: boolean;

};



const emptyUserForm: UserForm = {

  fullName: "",

  email: "",

  userType: "INTERNAL",

  roleCodes: ["SUPPLY_CHAIN"],

  password: "",

  isActive: true,

  isSuperAdmin: false,

};



function getRoleDescription(code: string) {

  const normalized = code.toUpperCase();



  if (normalized === "ADMIN") {

    return "Full access including user, role and system administration.";

  }



  if (normalized === "FINANCE") {

    return "Finance and AP visibility for invoices, payments and related records.";

  }



  if (normalized === "SUPPLY_CHAIN") {

    return "Vendor onboarding, portal access and supply chain visibility.";

  }



  if (normalized === "INTEGRATION_SUPPORT") {

    return "Monitor Oracle integration status, failures and retries.";

  }



  if (normalized === "VENDOR") {

    return "Vendor self-service access to POs, GRNs, invoices and payments.";

  }



  return "Custom portal role with configurable permissions.";

}



function getPermissionGroup(code: string) {

  const prefix = code.split(".")[0]?.toUpperCase();



  switch (prefix) {

    case "DASHBOARD":

      return "Dashboard";



    case "PO":

      return "Purchase Orders";



    case "GRN":

      return "GRNs";



    case "INVOICE":

      return "Invoices";



    case "PAYMENT":

      return "Payments";



    case "DOCUMENT":

      return "Documents";



    case "VENDOR":

      return "Vendor Management";



    case "USER":

      return "User Management";



    case "ROLE":

      return "Role Management";



    case "INTEGRATION":

      return "Oracle Integration";



    case "AUDIT":

      return "Audit";



    case "SETTINGS":

      return "System Configuration";



    default:

      return "Other";

  }

}



function createRoleCode(name: string) {

  return name

    .trim()

    .toUpperCase()

    .replace(/[^A-Z0-9]+/g, "_")

    .replace(/^_+|_+$/g, "");

}



export function UsersRolesPage() {

  const [activeTab, setActiveTab] =

    useState<TabType>("USERS");



  const [users, setUsers] =

    useState<PortalUser[]>([]);



  const [roles, setRoles] =

    useState<Role[]>([]);



  const [permissions, setPermissions] =

    useState<Permission[]>([]);



  const [rolePermissions, setRolePermissions] =

    useState<Record<string, string[]>>({});



  const [loading, setLoading] =

    useState(true);



  const [pageError, setPageError] =

    useState("");



  // ============================================================

  // USER MODAL

  // ============================================================



  const [userModalOpen, setUserModalOpen] =

    useState(false);



  const [userForm, setUserForm] =

    useState<UserForm>(emptyUserForm);



  const [userSaving, setUserSaving] =

    useState(false);



  const [userDeleting, setUserDeleting] =

    useState(false);



  const [userSetupEmailSending, setUserSetupEmailSending] =

    useState(false);



  const [userError, setUserError] =

    useState("");



  // ============================================================

  // ROLE MODAL

  // ============================================================



  const [roleModalOpen, setRoleModalOpen] =

    useState(false);



  const [roleName, setRoleName] =

    useState("");



  const [roleCode, setRoleCode] =

    useState("");



  const [roleSaving, setRoleSaving] =

    useState(false);



  const [roleError, setRoleError] =

    useState("");



  // ============================================================

  // PERMISSION MODAL

  // ============================================================



  const [

    permissionModalRole,

    setPermissionModalRole,

  ] = useState<Role | null>(null);



  const [

    selectedPermissions,

    setSelectedPermissions,

  ] = useState<string[]>([]);



  const [permissionSaving, setPermissionSaving] =

    useState(false);



  const [permissionMessage, setPermissionMessage] =

    useState("");



  const [permissionError, setPermissionError] =

    useState("");



  // ============================================================

  // LOAD DATA

  // ============================================================



  async function loadData() {

    setLoading(true);

    setPageError("");



    try {

      const [

        usersResponse,

        rolesResponse,

        permissionsResponse,

      ] = await Promise.all([

        api.get("/admin/users"),

        api.get("/admin/roles"),

        api.get("/admin/permissions"),

      ]);



      const loadedUsers: PortalUser[] =

        usersResponse.data ?? [];



      const loadedRoles: Role[] =

        rolesResponse.data ?? [];



      const loadedPermissions: Permission[] =

        permissionsResponse.data ?? [];



      setUsers(loadedUsers);

      setRoles(loadedRoles);

      setPermissions(loadedPermissions);



      const permissionEntries =

        await Promise.all(

          loadedRoles.map(async (role) => {

            if (

              role.code.toUpperCase() ===

              "ADMIN"

            ) {

              return [

                role.id,

                loadedPermissions.map(

                  (permission) =>

                    permission.id

                ),

              ] as const;

            }



            try {

              const response =

                await api.get(

                  `/admin/roles/${role.id}/permissions`

                );



              return [

                role.id,

                response.data ?? [],

              ] as const;

            } catch {

              return [

                role.id,

                [],

              ] as const;

            }

          })

        );



      setRolePermissions(

        Object.fromEntries(

          permissionEntries

        )

      );

    } catch (error) {

      setPageError(

        getApiErrorMessage(error)

      );

    } finally {

      setLoading(false);

    }

  }



  useEffect(() => {

    loadData();

  }, []);



  // ============================================================

  // COMPUTED DATA

  // ============================================================



  const permissionGroups =

    useMemo(() => {

      const groups: Record<

        string,

        Permission[]

      > = {};



      permissions.forEach(

        (permission) => {

          const group =

            getPermissionGroup(

              permission.code

            );



          if (!groups[group]) {

            groups[group] = [];

          }



          groups[group].push(

            permission

          );

        }

      );



      return groups;

    }, [permissions]);



  function countUsersForRole(

    roleCode: string

  ) {

    return users.filter(

      (user) =>

        user.roles?.some(

          (code) =>

            code.toUpperCase() ===

            roleCode.toUpperCase()

        )

    ).length;

  }



  function permissionCount(

    role: Role

  ) {

    if (

      role.code.toUpperCase() ===

      "ADMIN"

    ) {

      return permissions.length;

    }



  return (

      rolePermissions[role.id]

        ?.length ?? 0

    );

  }



  // ============================================================

  // ADD / EDIT USER

  // ============================================================



  function openAddUser() {

    setUserError("");



    setUserForm({

      ...emptyUserForm,

      roleCodes:

        roles.length > 0

          ? [

              roles.find(

                (role) =>

                  role.code ===

                  "SUPPLY_CHAIN"

              )?.code ??

                roles[0].code,

            ]

          : [],

    });



    setUserModalOpen(true);

  }



  function openEditUser(

    user: PortalUser

  ) {

    setUserError("");



    setUserForm({

      id: user.id,

      fullName: user.fullName,

      email: user.email,

      userType: user.userType,

      roleCodes:

        user.roles ?? [],

      password: "",

      isActive: user.isActive,

      isSuperAdmin:

        user.isSuperAdmin ?? false,

    });



    setUserModalOpen(true);

  }



  function toggleUserRole(

    roleCode: string

  ) {

    setUserForm(

      (current) => {

        const exists =

          current.roleCodes.includes(

            roleCode

          );



        return {

          ...current,



          roleCodes: exists

            ? current.roleCodes.filter(

                (code) =>

                  code !== roleCode

              )

            : [

                ...current.roleCodes,

                roleCode,

              ],

        };

      }

    );

  }



  async function unlockUserAccount(

    userId: string

  ) {

    setUserError("");



    try {

      await api.post(

        `/admin/users/${userId}/unlock`

      );



      await loadData();

    } catch (error) {

      setUserError(

        getApiErrorMessage(error)

      );

    }

  }



  async function resendPasswordSetupEmail() {

    if (!userForm.id) {

      return;

    }



    const selectedUser = users.find(

      (user) => user.id === userForm.id

    );



    if (

      selectedUser &&

      selectedUser.userType.toUpperCase() !== "INTERNAL"

    ) {

      setUserError(

        "Password setup email can be resent here only for internal users."

      );

      return;

    }



    setUserError("");

    setUserSetupEmailSending(true);



    try {

      const response = await api.post(

        `/admin/users/${userForm.id}/resend-setup-email`

      );



      toast.error(

        response.data?.message ||

          "Password setup email has been sent successfully."

      );

    } catch (error) {

      setUserError(

        getApiErrorMessage(error)

      );

    } finally {

      setUserSetupEmailSending(false);

    }

  }



  async function deleteUser() {

    if (!userForm.id) {

      return;

    }



    const selectedUser = users.find(

      (user) => user.id === userForm.id

    );



    const confirmed = await uiConfirm(

      `Delete ${selectedUser?.fullName || userForm.email || "this user"}?\n\n` +

        "This permanently removes the user when no business/audit records depend on the account. " +

        "If the account has historical references, the system will block deletion and you should disable the user instead."

    );



    if (!confirmed) {

      return;

    }



    setUserError("");

    setUserDeleting(true);



    try {

      await api.delete(

        `/admin/users/${userForm.id}`

      );



      setUserModalOpen(false);

      setUserForm(emptyUserForm);

      await loadData();

    } catch (error) {

      setUserError(

        getApiErrorMessage(error)

      );

    } finally {

      setUserDeleting(false);

    }

  }



  async function saveUser(

    event: React.FormEvent

  ) {

    event.preventDefault();



    setUserError("");

    setUserSaving(true);



    try {

      if (

        !userForm.fullName.trim()

      ) {

        throw new Error(

          "Full name is required."

        );

      }



      if (!userForm.email.trim()) {

        throw new Error(

          "Email is required."

        );

      }



      if (

        userForm.roleCodes.length === 0

      ) {

        throw new Error(

          "Select at least one role."

        );

      }



      const payload = {

        fullName:

          userForm.fullName.trim(),



        email:

          userForm.email.trim(),



        userType:

          userForm.id ? userForm.userType : "INTERNAL",



        roleCodes:

          userForm.roleCodes,



        password:

          userForm.id ? userForm.password : null,



        isActive:

          userForm.isActive,



        isSuperAdmin:

          userForm.isSuperAdmin,

      };



      if (userForm.id) {

        await api.put(

          `/admin/users/${userForm.id}`,

          payload

        );

      } else {

        await api.post(

          "/admin/users",

          payload

        );

      }



      setUserModalOpen(false);



      await loadData();

    } catch (error) {

      setUserError(

        getApiErrorMessage(error)

      );

    } finally {

      setUserSaving(false);

    }

  }



  // ============================================================

  // ADD ROLE

  // ============================================================



  function openAddRole() {

    setRoleName("");

    setRoleCode("");

    setRoleError("");

    setRoleModalOpen(true);

  }



  async function saveRole(

    event: React.FormEvent

  ) {

    event.preventDefault();



    setRoleError("");

    setRoleSaving(true);



    try {

      const finalName =

        roleName.trim();



      const finalCode =

        (

          roleCode.trim() ||

          createRoleCode(finalName)

        ).toUpperCase();



      if (!finalName) {

        throw new Error(

          "Role name is required."

        );

      }



      if (!finalCode) {

        throw new Error(

          "Role code is required."

        );

      }



      await api.post(

        "/admin/roles",

        {

          name: finalName,

          code: finalCode,

        }

      );



      setRoleModalOpen(false);



      await loadData();

    } catch (error) {

      setRoleError(

        getApiErrorMessage(error)

      );

    } finally {

      setRoleSaving(false);

    }

  }



  // ============================================================

  // PERMISSIONS

  // ============================================================



  // ---------------- Role members (double-click a role) ----------------
  type RoleMemberUser = { id: string; fullName: string; email: string; userType?: string };
  const [membersRole, setMembersRole] = useState<Role | null>(null);
  const [membersLocked, setMembersLocked] = useState(false);
  const [roleMembers, setRoleMembers] = useState<RoleMemberUser[]>([]);
  const [memberCandidates, setMemberCandidates] = useState<RoleMemberUser[]>([]);
  const [memberSearch, setMemberSearch] = useState("");
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersBusy, setMembersBusy] = useState(false);
  const [membersError, setMembersError] = useState("");

  async function loadRoleMembers(role: Role) {
    setMembersLoading(true);
    setMembersError("");
    try {
      const response = await api.get(`/admin/roles/${role.id}/members`);
      setMembersLocked(Boolean(response.data?.locked));
      setRoleMembers(response.data?.members ?? []);
      setMemberCandidates(response.data?.candidates ?? []);
    } catch (error) {
      setMembersError(getApiErrorMessage(error));
    } finally {
      setMembersLoading(false);
    }
  }

  function openRoleMembers(role: Role) {
    setMembersRole(role);
    setMemberSearch("");
    setRoleMembers([]);
    setMemberCandidates([]);
    void loadRoleMembers(role);
  }

  async function changeRoleMember(userId: string, action: "add" | "remove") {
    if (!membersRole) return;
    setMembersBusy(true);
    setMembersError("");
    try {
      if (action === "add") {
        await api.post(`/admin/roles/${membersRole.id}/members`, { userId });
      } else {
        await api.delete(`/admin/roles/${membersRole.id}/members/${userId}`);
      }
      await loadRoleMembers(membersRole);
      await loadData();
    } catch (error) {
      setMembersError(getApiErrorMessage(error));
    } finally {
      setMembersBusy(false);
    }
  }


  async function openPermissions(

    role: Role

  ) {

    setPermissionMessage("");

    setPermissionError("");



    setPermissionModalRole(

      role

    );



    if (

      role.code.toUpperCase() ===

      "ADMIN"

    ) {

      setSelectedPermissions(

        permissions.map(

          (permission) =>

            permission.id

        )

      );



      return;

    }



    try {

      const response =

        await api.get(

          `/admin/roles/${role.id}/permissions`

        );



      setSelectedPermissions(

        response.data ?? []

      );

    } catch (error) {

      setPermissionError(

        getApiErrorMessage(error)

      );



      setSelectedPermissions([]);

    }

  }



  function togglePermission(

    permissionId: string

  ) {

    if (

      permissionModalRole?.code.toUpperCase() ===

      "ADMIN"

    ) {

      return;

    }



    setSelectedPermissions(

      (current) =>

        current.includes(

          permissionId

        )

          ? current.filter(

              (id) =>

                id !== permissionId

            )

          : [

              ...current,

              permissionId,

            ]

    );

  }



  function setPermissionGroup(

    groupPermissions: Permission[],

    checked: boolean

  ) {

    if (

      permissionModalRole?.code.toUpperCase() ===

      "ADMIN"

    ) {

      return;

    }



    const ids =

      groupPermissions.map(

        (permission) =>

          permission.id

      );



    setSelectedPermissions(

      (current) => {

        if (checked) {

          return Array.from(

            new Set([

              ...current,

              ...ids,

            ])

          );

        }



        return current.filter(

          (id) =>

            !ids.includes(id)

        );

      }

    );

  }



  async function savePermissions() {

    if (!permissionModalRole) {

      return;

    }



    if (

      permissionModalRole.code.toUpperCase() ===

      "ADMIN"

    ) {

      return;

    }



    setPermissionSaving(true);

    setPermissionError("");

    setPermissionMessage("");



    try {

      await api.put(

        `/admin/roles/${permissionModalRole.id}/permissions`,

        {

          permissionIds:

            selectedPermissions,

        }

      );



      setRolePermissions(

        (current) => ({

          ...current,



          [permissionModalRole.id]:

            selectedPermissions,

        })

      );



      setPermissionMessage(

        "Permissions saved successfully."

      );

    } catch (error) {

      setPermissionError(

        getApiErrorMessage(error)

      );

    } finally {

      setPermissionSaving(false);

    }

  }



  const [userSearch, setUserSearch] = useState("");
  const [roleSearch, setRoleSearch] = useState("");
  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return [u.fullName, u.email, u.userType, u.isActive ? "active" : "inactive", ...(u.roles ?? [])]
      .some((v) => String(v ?? "").toLowerCase().includes(q));
  });
  const filteredRoles = roles.filter((r) => {
    const q = roleSearch.trim().toLowerCase();
    if (!q) return true;
    return [r.name, r.code].some((v) => String(v ?? "").toLowerCase().includes(q));
  });
  const usersPaging = useRecordsPagination(filteredUsers.length, [userSearch]);

  const rolesPaging = useRecordsPagination(filteredRoles.length, [roleSearch]);



  return (

    <div className="page-card users-roles-page">

      {/* ========================================================

          HEADER

      ======================================================== */}



      <div className="users-roles-header">

        <div>

          <h2>

            Users &amp; Roles

          </h2>



          <p>

            Control who can access

            the portal and what they

            can do.

          </p>

        </div>
        <div style={{ flex: "0 0 auto", marginLeft: "auto" }}>
          <ListToolbar
            searchValue={activeTab === "USERS" ? userSearch : roleSearch}
            onSearchChange={activeTab === "USERS" ? setUserSearch : setRoleSearch}
            searchPlaceholder={activeTab === "USERS" ? "Search name, email, type or role..." : "Search roles..."}
            filters={[]}
          />
        </div>

<div className="users-roles-tabs">

        <button

          type="button"

          className={

            activeTab === "USERS"

              ? "active"

              : ""

          }

          onClick={() =>

            setActiveTab("USERS")

          }

        >

          Users

        </button>



        <button

          type="button"

          className={

            activeTab === "ROLES"

              ? "active"

              : ""

          }

          onClick={() =>

            setActiveTab("ROLES")

          }

        >

          Roles

        </button>

      </div>

      </div>



      {/* ========================================================

          TABS

      ======================================================== */}



      



      {pageError && (

        <div className="form-error">

          {pageError}

        </div>

      )}



      {loading ? (

        <PageSkeleton />

      ) : activeTab === "USERS" ? (

        <>

          {/* ====================================================

              USERS TAB

          ==================================================== */}



          <div className="users-roles-toolbar">

            <div>

              <strong>

                {filteredUsers.length}

              </strong>{" "}

              {filteredUsers.length === 1

                ? "user"

                : "users"}

            </div>



            <button

              type="button"

              className="primary-btn"

              onClick={openAddUser}

            >

              + Add User

            </button>

          </div>



          <div className="users-roles-table-wrap">

            <table className="data-table users-roles-table">

              <thead>

                <tr>

                  <th>Name</th>

                  <th>Email</th>

                  <th>Type</th>

                  <th>Roles</th>

                  <th>Status</th>

                  <th>Action</th>

                </tr>

              </thead>



              <tbody>

                {filteredUsers.slice(usersPaging.start, usersPaging.end).map(

                  (user) => (

                    <tr

                      key={user.id} onDoubleClick={() => openEditUser(user)} title="Double-click to edit" style={{ cursor: "pointer" }}

                    >

                      <td>

                        <strong>

                          {user.fullName}

                        </strong>

                      </td>



                      <td>

                        {user.email}

                      </td>



                      <td>

                        {user.userType}

                      </td>



                      <td>

                        <div className="role-chip-list">

                          {user.roles

                            ?.length ? (

                            user.roles.map(

                              (role) => (

                                <span

                                  key={

                                    role

                                  }

                                  className="role-chip"

                                >

                                  {role}

                                </span>

                              )

                            )

                          ) : (

                            "-"

                          )}

                        </div>

                      </td>



                      <td>

                        <StatusBadge status={(user.isLocked

                            ? "Locked"

                            : user.isActive

                              ? "Active"

                              : "Disabled")} />

                      </td>



                      <td>

                        <ActionIconButton action="Edit"

                          type="button"

                          

                          onClick={() =>

                            openEditUser(

                              user

                            )

                          }

                         />

                      </td>

                    </tr>

                  )

                )}



                {filteredUsers.length ===

                  0 && (

                  <tr>

                    <td

                      colSpan={6}

                      className="empty"

                    >

                      No users found.

                    </td>

                  </tr>

                )}

              </tbody>

            </table>

            <RecordsPagination total={filteredUsers.length} page={usersPaging.page} pages={usersPaging.pages} onPage={usersPaging.setPage} noun="users" />

          </div>

        </>

      ) : (

        <>

          {/* ====================================================

              ROLES TAB

          ==================================================== */}



          <div className="users-roles-toolbar">

            <div>

              <strong>

                {filteredRoles.length}

              </strong>{" "}

              {filteredRoles.length === 1

                ? "role"

                : "roles"}

            </div>



            <button

              type="button"

              className="primary-btn"

              onClick={openAddRole}

            >

              + Add Role

            </button>

          </div>



          <div className="users-roles-table-wrap">

            <table className="data-table users-roles-table roles-table">

              <thead>

                <tr>

                  <th>Role</th>

                  <th>Description</th>

                  <th>Users</th>

                  <th>

                    Permissions

                  </th>

                  <th>Action</th>

                </tr>

              </thead>



              <tbody>

                {filteredRoles.slice(rolesPaging.start, rolesPaging.end).map(

                  (role) => (

                    <tr key={role.id} onDoubleClick={() => openRoleMembers(role)} title="Double-click to manage members" style={{ cursor: "pointer" }}>

                      <td>

                        <div className="role-name-cell">

                          <strong>

                            {role.name}

                          </strong>



                          {role.code ===

                            "ADMIN" && (

                            <span className="built-in-badge">

                              🔒 Built-in

                            </span>

                          )}

                        </div>



                        <small>

                          {role.code}

                        </small>

                      </td>



                      <td className="role-description">

                        {getRoleDescription(

                          role.code

                        )}

                      </td>



                      <td>

                        {countUsersForRole(

                          role.code

                        )}

                      </td>



                      <td>

                        <button

                          type="button"

                          className="permission-count-btn"

                          onClick={() =>

                            openPermissions(

                              role

                            )

                          }

                        >

                          {permissionCount(

                            role

                          )}{" "}

                          granted

                        </button>

                      </td>



                      <td>

                        <button

                          type="button"

                          className="table-btn"

                          onClick={() =>

                            openPermissions(

                              role

                            )

                          }

                        >

                          Permissions</button>{" "}<button type="button" className="table-btn" onClick={() => openRoleMembers(role)}>Members</button></td></tr>

                  )

                )}



                {filteredRoles.length ===

                  0 && (

                  <tr>

                    <td

                      colSpan={5}

                      className="empty"

                    >

                      No roles found.

                    </td>

                  </tr>

                )}

              </tbody>

            </table>

            <RecordsPagination total={filteredRoles.length} page={rolesPaging.page} pages={rolesPaging.pages} onPage={rolesPaging.setPage} noun="roles" />

          </div>

        </>

      )}



      {/* ========================================================

          ADD / EDIT USER MODAL

      ======================================================== */}



      {userModalOpen && (

        <div

          className="admin-modal-backdrop"

          onMouseDown={() =>

            setUserModalOpen(

              false

            )

          }

        >

          <div

            className="admin-modal user-modal"

            onMouseDown={(

              event

            ) =>

              event.stopPropagation()

            }

          >

            <div className="admin-modal-header">

              <div>

                <h3>

                  {userForm.id

                    ? "Edit User"

                    : "Add User"}

                </h3>



                <p>

                  Configure portal

                  identity and role

                  access.

                </p>

              </div>



              <button

                type="button"

                className="admin-modal-close"

                onClick={() =>

                  setUserModalOpen(

                    false

                  )

                }

              >

                ×

              </button>

            </div>



            <form

              onSubmit={saveUser}

              className="admin-modal-body"

            >

              <div className="admin-form-grid">

                <label>

                  Full Name



                  <input

                    value={

                      userForm.fullName

                    }

                    onChange={(

                      event

                    ) =>

                      setUserForm({

                        ...userForm,

                        fullName:

                          event.target

                            .value,

                      })

                    }

                    required

                  />

                </label>



                <label>

                  Email



                  <input

                    type="email"

                    name={userForm.id ? "edit-user-email" : "new-internal-user-email"}

                    autoComplete="off"

                    value={

                      userForm.email

                    }

                    onChange={(

                      event

                    ) =>

                      setUserForm({

                        ...userForm,

                        email:

                          event.target

                            .value,

                      })

                    }

                    required

                  />

                </label>



                <label>

                  User Type



                  {userForm.id ? (

                    <select

                      value={

                        userForm.userType

                      }

                      onChange={(

                        event

                      ) =>

                        setUserForm({

                          ...userForm,

                          userType:

                            event.target

                              .value,

                        })

                      }

                    >

                      <option value="INTERNAL">

                        INTERNAL

                      </option>



                      <option value="ADMIN">

                        ADMIN

                      </option>



                      <option value="VENDOR">

                        VENDOR

                      </option>

                    </select>

                  ) : (

                    <input

                      type="text"

                      value="INTERNAL"

                      readOnly

                      aria-readonly="true"

                    />

                  )}

                </label>



                {userForm.id && (

                  <label>

                    New Password (Optional)



                    <input

                      type="password"

                      value={

                        userForm.password

                      }

                      onChange={(

                        event

                      ) =>

                        setUserForm({

                          ...userForm,

                          password:

                            event.target

                              .value,

                        })

                      }

                      autoComplete="new-password"

                    />

                  </label>

                )}

              </div>



              <div className="admin-form-section">

                <h4>

                  Roles

                </h4>



                <div className="role-selection-grid">

                  {(userForm.id

                    ? roles

                    : roles.filter((role) =>

                        ["FINANCE", "SUPPLY_CHAIN"].includes(

                          role.code.toUpperCase()

                        )

                      )

                  ).map(

                    (role) => (

                      <label

                        key={

                          role.id

                        }

                        className="role-selection"

                      >

                        <input

                          type="checkbox"

                          checked={userForm.roleCodes.includes(

                            role.code

                          )}

                          onChange={() =>

                            toggleUserRole(

                              role.code

                            )

                          }

                        />



                        <span>

                          <strong>

                            {role.name}

                          </strong>



                          <small>

                            {

                              role.code

                            }

                          </small>

                        </span>

                      </label>

                    )

                  )}

                </div>

              </div>



              <div className="user-status-options">

                <label>

                  <input

                    type="checkbox"

                    checked={

                      userForm.isActive

                    }

                    onChange={(

                      event

                    ) =>

                      setUserForm({

                        ...userForm,

                        isActive:

                          event.target

                            .checked,

                      })

                    }

                  />



                  Active User

                </label>



                <label>

                  <input

                    type="checkbox"

                    checked={

                      userForm.isSuperAdmin

                    }

                    onChange={(

                      event

                    ) =>

                      setUserForm({

                        ...userForm,

                        isSuperAdmin:

                          event.target

                            .checked,

                      })

                    }

                  />



                  Super Admin

                </label>

              </div>



              {userForm.id && (() => {

                const selectedUser = users.find(

                  (user) => user.id === userForm.id

                );



                if (!selectedUser) return null;



                return (

                  <div className="user-account-status-card">

                    <div className="user-account-status-head">

                      <div>

                        <strong>Account Status</strong>

                        <StatusBadge status={(selectedUser.isLocked

                            ? "Locked"

                            : selectedUser.isActive

                              ? "Active"

                              : "Disabled")} />

                      </div>



                      {selectedUser.isLocked && (

                        <button

                          type="button"

                          className="secondary-btn unlock-account-btn"

                          onClick={() =>

                            unlockUserAccount(selectedUser.id)

                          }

                        >

                          Unlock Account

                        </button>

                      )}

                    </div>



                    <div className="user-account-status-grid">

                      <div>

                        <small>Failed Login Attempts</small>

                        <strong>{selectedUser.failedLoginAttempts ?? 0}</strong>

                      </div>



                      <div>

                        <small>Locked Until</small>

                        <strong>

                          {selectedUser.lockoutUntil

                            ? new Date(selectedUser.lockoutUntil).toLocaleString("en-GB", {

                                day: "2-digit",

                                month: "short",

                                year: "numeric",

                                hour: "2-digit",

                                minute: "2-digit",

                                hour12: true,

                              })

                            : "—"}

                        </strong>

                      </div>

                    </div>

                  </div>

                );

              })()}



              {userError && (

                <div className="form-error">

                  {userError}

                </div>

              )}



              <div className="admin-modal-actions">

                {userForm.id && (

                  <>

                    <button

                      type="button"

                      className="danger-btn"

                      disabled={

                        userSaving ||

                        userDeleting ||

                        userSetupEmailSending

                      }

                      onClick={deleteUser}

                    >

                      {userDeleting

                        ? "Deleting..."

                        : "Delete User"}

                    </button>



                    {userForm.userType.toUpperCase() === "INTERNAL" && (

                      <button

                        type="button"

                        className="secondary-btn"

                        disabled={

                          userSaving ||

                          userDeleting ||

                          userSetupEmailSending

                        }

                        onClick={resendPasswordSetupEmail}

                      >

                        {userSetupEmailSending

                          ? "Sending..."

                          : "Resend Password Setup Email"}

                      </button>

                    )}

                  </>

                )}



                <span style={{ flex: 1 }} />



                <button

                  type="button"

                  className="secondary-btn"

                  disabled={

                    userSaving ||

                    userDeleting ||

                    userSetupEmailSending

                  }

                  onClick={() =>

                    setUserModalOpen(

                      false

                    )

                  }

                >

                  Cancel

                </button>



                <button

                  type="submit"

                  className="primary-btn"

                  disabled={

                    userSaving ||

                    userDeleting ||

                    userSetupEmailSending

                  }

                >

                  {userSaving

                    ? "Saving..."

                    : userForm.id

                      ? "Save Changes"

                      : "Add User & Send Email"}

                </button>

              </div>

            </form>

          </div>

        </div>

      )}



      {/* ========================================================

          ADD ROLE MODAL

      ======================================================== */}



      {roleModalOpen && (

        <div

          className="admin-modal-backdrop"

          onMouseDown={() =>

            setRoleModalOpen(

              false

            )

          }

        >

          <div

            className="admin-modal small-admin-modal"

            onMouseDown={(

              event

            ) =>

              event.stopPropagation()

            }

          >

            <div className="admin-modal-header">

              <div>

                <h3>

                  Add Role

                </h3>



                <p>

                  Create a new portal

                  role. Permissions can

                  be assigned afterward.

                </p>

              </div>



              <button

                type="button"

                className="admin-modal-close"

                onClick={() =>

                  setRoleModalOpen(

                    false

                  )

                }

              >

                ×

              </button>

            </div>



            <form

              onSubmit={saveRole}

              className="admin-modal-body"

            >

              <label>

                Role Name



                <input

                  value={roleName}

                  placeholder="e.g. Procurement"

                  onChange={(

                    event

                  ) => {

                    const value =

                      event.target

                        .value;



                    setRoleName(

                      value

                    );



                    setRoleCode(

                      createRoleCode(

                        value

                      )

                    );

                  }}

                  required

                />

              </label>



              <label>

                Role Code



                <input

                  value={roleCode}

                  placeholder="PROCUREMENT"

                  onChange={(

                    event

                  ) =>

                    setRoleCode(

                      event.target

                        .value

                        .toUpperCase()

                    )

                  }

                  required

                />

              </label>



              {roleError && (

                <div className="form-error">

                  {roleError}

                </div>

              )}



              <div className="admin-modal-actions">

                <button

                  type="button"

                  className="secondary-btn"

                  onClick={() =>

                    setRoleModalOpen(

                      false

                    )

                  }

                >

                  Cancel

                </button>



                <button

                  type="submit"

                  className="primary-btn"

                  disabled={

                    roleSaving

                  }

                >

                  {roleSaving

                    ? "Creating..."

                    : "Add Role"}

                </button>

              </div>

            </form>

          </div>

        </div>

      )}



      {/* ========================================================

          PERMISSIONS MODAL

      ======================================================== */}



      {membersRole && (
        <div className="admin-modal-backdrop" onMouseDown={() => setMembersRole(null)}>
          <div className="admin-modal members-modal" onMouseDown={(event) => event.stopPropagation()}>
            <div className="admin-modal-header">
              <div>
                <h3>{membersRole.name} Members</h3>
                <p>{membersLocked ? "Members of this role cannot be changed here." : "Add or remove people in this role."}</p>
              </div>
              <button type="button" className="admin-modal-close" onClick={() => setMembersRole(null)}>×</button>
            </div>
            <div className="admin-modal-body">
              {membersError && <div className="form-error">{membersError}</div>}
              {membersLoading && <p className="members-empty">Loading...</p>}
              <div className="members-section-title">Members ({roleMembers.length})</div>
              {roleMembers.length === 0 && !membersLoading && <p className="members-empty">No members yet.</p>}
              {roleMembers.map((member) => (
                <div key={member.id} className="members-row">
                  <span className="members-avatar no-initcap">{(member.fullName || "?").trim().charAt(0).toUpperCase()}</span>
                  <span className="members-info">
                    <strong>{member.fullName}</strong>
                    <small className="no-initcap">{member.email}</small>
                  </span>
                  {!membersLocked && (
                    <button type="button" className="members-btn remove" disabled={membersBusy} onClick={() => changeRoleMember(member.id, "remove")}>Remove</button>
                  )}
                </div>
              ))}
              {!membersLocked && (
                <>
                  <div className="members-section-title spaced">Add Member</div>
                  <input
                    type="text"
                    className="members-search"
                    placeholder="Search Internal Users By Name Or Email"
                    value={memberSearch}
                    onChange={(event) => setMemberSearch(event.target.value)}
                  />
                  <div className="members-candidates">
                    {memberCandidates
                      .filter((candidate) => {
                        const q = memberSearch.trim().toLowerCase();
                        return !q || candidate.fullName.toLowerCase().includes(q) || candidate.email.toLowerCase().includes(q);
                      })
                      .slice(0, 30)
                      .map((candidate) => (
                        <div key={candidate.id} className="members-row">
                          <span className="members-avatar no-initcap">{(candidate.fullName || "?").trim().charAt(0).toUpperCase()}</span>
                          <span className="members-info">
                            <strong>{candidate.fullName}</strong>
                            <small className="no-initcap">{candidate.email}</small>
                          </span>
                          <button type="button" className="members-btn add" disabled={membersBusy} onClick={() => changeRoleMember(candidate.id, "add")}>Add</button>
                        </div>
                      ))}
                  </div>
                </>
              )}
            </div>
            <div className="admin-modal-actions">
              <button type="button" className="secondary-btn" onClick={() => setMembersRole(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {permissionModalRole && (

        <div

          className="admin-modal-backdrop"

          onMouseDown={() =>

            setPermissionModalRole(

              null

            )

          }

        >

          <div

            className="admin-modal permission-modal"

            onMouseDown={(

              event

            ) =>

              event.stopPropagation()

            }

          >

            <div className="admin-modal-header">

              <div>

                <h3>

                  {

                    permissionModalRole.name

                  }{" "}

                  Permissions

                </h3>



                <p>

                  Configure what this

                  role can access and

                  manage.

                </p>

              </div>



              <button

                type="button"

                className="admin-modal-close"

                onClick={() =>

                  setPermissionModalRole(

                    null

                  )

                }

              >

                ×

              </button>

            </div>



            <div className="permission-modal-scroll">

              {permissionModalRole.code.toUpperCase() ===

                "ADMIN" && (

                <div className="admin-permission-note">

                  Administrator has

                  unrestricted access.

                  Its permissions cannot

                  be reduced.

                </div>

              )}



              {Object.entries(

                permissionGroups

              ).map(

                ([

                  groupName,

                  groupPermissions,

                ]) => {

                  const allChecked =

                    groupPermissions.every(

                      (permission) =>

                        selectedPermissions.includes(

                          permission.id

                        )

                    );



                  return (

                    <section

                      className="permission-group"

                      key={

                        groupName

                      }

                    >

                      <div className="permission-group-header">

                        <h4>

                          {

                            groupName

                          }

                        </h4>



                        {permissionModalRole.code.toUpperCase() !==

                          "ADMIN" && (

                          <button

                            type="button"

                            onClick={() =>

                              setPermissionGroup(

                                groupPermissions,

                                !allChecked

                              )

                            }

                          >

                            {allChecked

                              ? "Clear all"

                              : "Select all"}

                          </button>

                        )}

                      </div>



                      <div className="permission-modal-grid">

                        {groupPermissions.map(

                          (

                            permission

                          ) => (

                            <label

                              key={

                                permission.id

                              }

                              className="modal-permission-check"

                            >

                              <input

                                type="checkbox"

                                disabled={

                                  permissionModalRole.code.toUpperCase() ===

                                  "ADMIN"

                                }

                                checked={selectedPermissions.includes(

                                  permission.id

                                )}

                                onChange={() =>

                                  togglePermission(

                                    permission.id

                                  )

                                }

                              />



                              <span>

                                <strong>

                                  {

                                    permission.code

                                  }

                                </strong>



                                <small>

                                  {

                                    permission.name

                                  }

                                </small>

                              </span>

                            </label>

                          )

                        )}

                      </div>

                    </section>

                  );

                }

              )}

            </div>



            {permissionMessage && (

              <div className="success-note permission-feedback">

                {

                  permissionMessage

                }

              </div>

            )}



            {permissionError && (

              <div className="form-error permission-feedback">

                {

                  permissionError

                }

              </div>

            )}



            <div className="admin-modal-actions permission-modal-actions">

              <button

                type="button"

                className="secondary-btn"

                onClick={() =>

                  setPermissionModalRole(

                    null

                  )

                }

              >

                Close

              </button>



              {permissionModalRole.code.toUpperCase() !==

                "ADMIN" && (

                <button

                  type="button"

                  className="primary-btn"

                  disabled={

                    permissionSaving

                  }

                  onClick={

                    savePermissions

                  }

                >

                  {permissionSaving

                    ? "Saving..."

                    : "Save Permissions"}

                </button>

              )}

            </div>

          </div>

        </div>

      )}

    </div>

  );

}