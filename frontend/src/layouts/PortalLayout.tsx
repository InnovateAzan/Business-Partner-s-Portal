import { formatPakistanFiscalWindowStart } from "../utils/pakistanFiscalWindow";
import { UserMenu } from "../components/UserMenu";
import { useGlobalFilter, setGlobalFilter, clearGlobalFilter, AGE_BUCKETS } from "../lib/globalFilter";
import { FilterChips } from "../components/dashboard/CrossFilter";
import { LastUpdated } from "../components/LastUpdated";
import {
  useEffect,
  useRef,
  useState,
} from "react";

import {
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from "react-router-dom";

import {
  useAuth,
} from "../auth/AuthContext";

import {
  api,
} from "../api/client";

import {
  DATA_UPDATED_EVENT,
  markNavigation,
} from "../api/swrCache";

import {
  getMySupplier,
} from "../api/portal";

import {
  Icon,
} from "../components/Icons";

import type {
  OracleSupplier,
} from "../types";

type MenuItem = [
  string,
  string,
  string,
];

type NotificationItem = {
  id: string;
  title: string;
  message: string;
  notificationType?: string;
  entityType?: string;
  entityId?: string;
  isRead: boolean;
  createdAt: string;
};

export function PortalLayout() {
  const {
    user,
    logout,
    hasPermission,
  } =
    useAuth();

  const navigate =
    useNavigate();

  const location =
    useLocation();

  // Page data refresh: when background data differs from what was shown instantly, reload the page content once.
  const [dataVersion, setDataVersion] = useState(0);
  const lastPathRef = useRef<string | null>(null);
  if (lastPathRef.current !== location.pathname) {
    lastPathRef.current = location.pathname;
    markNavigation();
  }
  useEffect(() => {
    let timer: number | undefined;
    const onUpdated = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setDataVersion((v) => v + 1), 300);
    };
    window.addEventListener(DATA_UPDATED_EVENT, onUpdated);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(DATA_UPDATED_EVENT, onUpdated);
    };
  }, []);

  const [
    unreadCount,
    setUnreadCount,
  ] =
    useState(0);

  const [
    notifications,
    setNotifications,
  ] =
    useState<
      NotificationItem[]
    >([]);

  const [
    notificationOpen,
    setNotificationOpen,
  ] =
    useState(false);

  const [
    notificationLoading,
    setNotificationLoading,
  ] =
    useState(false);

  const notificationRef =
    useRef<
      HTMLDivElement | null
    >(null);

  const profileRef =
    useRef<
      HTMLDivElement | null
    >(null);

  const [
    profileOpen,
    setProfileOpen,
  ] =
    useState(false);

  const [
    profileLoading,
    setProfileLoading,
  ] =
    useState(false);

  const [
    supplier,
    setSupplier,
  ] =
    useState<
      OracleSupplier | null
    >(null);

  const notificationPinnedRef = useRef(false);
  const profilePinnedRef = useRef(false);

  const [sidebarHovered, setSidebarHovered] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const sidebarExpanded = sidebarHovered || mobileSidebarOpen;

  useEffect(() => {
    setMobileSidebarOpen(
      false
    );
  }, [
    location.pathname,
  ]);

  useEffect(() => {
    const handleResize =
      () => {
        if (
          window.innerWidth >
          760
        ) {
          setMobileSidebarOpen(
            false
          );
        }
      };

    window.addEventListener(
      "resize",
      handleResize
    );

    return () =>
      window.removeEventListener(
        "resize",
        handleResize
      );
  }, []);

  useEffect(() => {
    if (
      window.innerWidth <=
      760
    ) {
      document.body.style.overflow =
        mobileSidebarOpen
          ? "hidden"
          : "";
    }

    return () => {
      document.body.style.overflow =
        "";
    };
  }, [
    mobileSidebarOpen,
  ]);

  // ============================================================
  // UNREAD COUNT
  // ============================================================

  useEffect(() => {
    if (!user) {
      return;
    }

    let mounted =
      true;

    const loadUnreadCount =
      async () => {
        try {
          const response =
            await api.get(
              "/notifications/unread-count"
            );

          if (mounted) {
            setUnreadCount(
              response.data?.count ??
                0
            );
          }
        } catch {
          // Notification failure
          // should not block UI.
        }
      };

    loadUnreadCount();

    const timer =
      window.setInterval(
        loadUnreadCount,
        30000
      );

    return () => {
      mounted =
        false;

      window.clearInterval(
        timer
      );
    };
  }, [
    user,
  ]);

  // ============================================================
  // CLOSE NOTIFICATION / PROFILE POPUP
  // ============================================================

  useEffect(() => {
    const handleOutsideClick =
      (
        event:
          MouseEvent
      ) => {
        if (
          notificationRef.current &&
          !notificationRef.current.contains(
            event.target as Node
          )
        ) {
          notificationPinnedRef.current = false;
          setNotificationOpen(
            false
          );
        }

        if (
          profileRef.current &&
          !profileRef.current.contains(
            event.target as Node
          )
        ) {
          profilePinnedRef.current = false;
          setProfileOpen(
            false
          );
        }
      };

    const handleEscape =
      (
        event:
          KeyboardEvent
      ) => {
        if (
          event.key ===
          "Escape"
        ) {
          notificationPinnedRef.current = false;
          profilePinnedRef.current = false;
          setNotificationOpen(
            false
          );

          setProfileOpen(
            false
          );
        }
      };

    document.addEventListener(
      "mousedown",
      handleOutsideClick
    );

    document.addEventListener(
      "keydown",
      handleEscape
    );

    return () => {
      document.removeEventListener(
        "mousedown",
        handleOutsideClick
      );

      document.removeEventListener(
        "keydown",
        handleEscape
      );
    };
  }, []);

  if (!user) {
    return null;
  }

  const isVendor =
    user.userType ===
    "VENDOR";

  const isAdmin =
    user.userType ===
    "ADMIN";

  const internalRoles =
    (
      user.roles ??
      []
    ).map(
      (role) =>
        role.toUpperCase()
    );

  const isFinance =
    !isVendor &&
    !isAdmin &&
    (
      internalRoles.includes(
        "FINANCE"
      ) ||
      user.permissions.includes(
        "INVOICE.VIEW_ALL"
      )
    );

  const isSupplyChain =
    !isVendor &&
    !isAdmin &&
    !isFinance &&
    (
      internalRoles.includes(
        "SUPPLY_CHAIN"
      ) ||
      user.permissions.includes(
        "VENDOR.MANAGE"
      )
    );

  // ============================================================
  // SIDEBAR
  // ============================================================

  const can =
    (
      permission:
        string
    ) =>
      hasPermission(
        permission
      );

  const items:
    MenuItem[] =
    isVendor
      ? [
          ...(can(
            "DASHBOARD.VIEW"
          )
            ? [
                [
                  "/vendor",
                  "Dashboard",
                  "dashboard",
                ] as MenuItem,
              ]
            : []),

          ...(can(
            "PO.VIEW"
          )
            ? [
                [
                  "/purchase-orders",
                  "Purchase Orders",
                  "po",
                ] as MenuItem,
              ]
            : []),

          ...(can(
            "INVOICE.CREATE"
          )
            ? [
                [
                  "/invoices/new",
                  "Submit Invoice",
                  "invoice",
                ] as MenuItem,
              ]
            : []),

          ...(
            can(
              "INVOICE.VIEW_OWN"
            ) ||
            can(
              "INVOICE.VIEW_ALL"
            )
              ? [
                  [
                    "/invoices",
                    "Invoice History",
                    "history",
                  ] as MenuItem,
                ]
              : []
          ),

          ...(can(
            "PAYMENT.VIEW"
          )
            ? [
                [
                  "/payments",
                  "Payments",
                  "payment",
                ] as MenuItem,
              ]
            : []),
        ]
      : isAdmin
        ? [
            [
              "/admin",
              "Dashboard",
              "dashboard",
            ],

            [
              "/admin/users-roles",
              "Users & Roles",
              "admin",
            ],

            [
              "/admin/vendors",
              "Vendor Access",
              "po",
            ],

            [
              "/integration",
              "Integration Support",
              "integration",
            ],

            [
              "/admin/audit",
              "Audit Logs",
              "history",
            ],
          ]
        : isFinance
          ? [
              ...(can(
                "DASHBOARD.VIEW"
              )
                ? [
                    [
                      "/internal",
                      "Dashboard",
                      "dashboard",
                    ] as MenuItem,
                  ]
                : []),

              ...(can(
                "INVOICE.VIEW_ALL"
              )
                ? [
                    [
                      "/finance/invoices",
                      "Invoice Records",
                      "invoice",
                    ] as MenuItem,
                  ]
                : []),

              ...(internalRoles.includes("FINANCE_HEAD") || internalRoles.includes("HEAD_OF_FINANCE")
                ? [["/finance/gl-date-revision", "GL Date Revision", "history"] as MenuItem]
                : []),

              ...(can(
                "INTEGRATION.VIEW"
              )
                ? [
                    [
                      "/integration",
                      "Integration Issues",
                      "integration",
                    ] as MenuItem,
                  ]
                : []),
            ]
          : isSupplyChain
            ? [
                ...(can(
                  "DASHBOARD.VIEW"
                )
                  ? [
                      [
                        "/internal",
                        "Dashboard",
                        "dashboard",
                      ] as MenuItem,
                    ]
                  : []),

                ...(can(
                  "VENDOR.MANAGE"
                )
                  ? [
                      [
                        "/supply-chain/vendors",
                        "Vendor Access",
                        "admin",
                      ] as MenuItem,
                    ]
                  : []),

                ...(
                  can(
                    "SUPPLY_CHAIN_GRN_VIEW"
                  ) ||
                  can(
                    "VENDOR.MANAGE"
                  )
                    ? [
                        [
                          "/supply-chain/qc-pending-grns",
                          "QC Pending GRNs",
                          "grn",
                        ] as MenuItem,
                      ]
                    : []
                ),
              ]
            : [
                ...(can(
                  "DASHBOARD.VIEW"
                )
                  ? [
                      [
                        "/internal",
                        "Dashboard",
                        "dashboard",
                      ] as MenuItem,
                    ]
                  : []),

                ...(can(
                  "INTEGRATION.VIEW"
                )
                  ? [
                      [
                        "/integration",
                        "Integration Support",
                        "integration",
                      ] as MenuItem,
                    ]
                  : []),
              ];

  // ============================================================
  // NOTIFICATIONS
  // ============================================================

  const loadNotifications =
    async () => {
      try {
        setNotificationLoading(
          true
        );

        const response =
          await api.get(
            "/notifications"
          );

        const data =
          Array.isArray(
            response.data
          )
            ? response.data
            : response.data
                ?.items ??
              [];

        setNotifications(
          data.slice(
            0,
            5
          )
        );
      } catch {
        setNotifications(
          []
        );
      } finally {
        setNotificationLoading(
          false
        );
      }
    };

  const handleNotificationClick = () => {
    if (notificationPinnedRef.current) {
      notificationPinnedRef.current = false;
      setNotificationOpen(false);
      return;
    }
    notificationPinnedRef.current = true;
    profilePinnedRef.current = false;
    setProfileOpen(false);
    if (!notificationOpen) void loadNotifications();
    setNotificationOpen(true);
  };

  const markNotificationRead =
    async (
      notification:
        NotificationItem
    ) => {
      if (
        notification.isRead
      ) {
        return;
      }

      try {
        await api.put(
          `/notifications/${notification.id}/read`
        );

        setNotifications(
          (
            current
          ) =>
            current.map(
              (
                item
              ) =>
                item.id ===
                notification.id
                  ? {
                      ...item,
                      isRead:
                        true,
                    }
                  : item
            )
        );

        setUnreadCount(
          (
            current
          ) =>
            Math.max(
              0,
              current -
                1
            )
        );
      } catch {
        // Ignore update errors.
      }
    };

  const markAllRead =
    async () => {
      try {
        await api.put(
          "/notifications/read-all"
        );

        setNotifications(
          (
            current
          ) =>
            current.map(
              (
                item
              ) => ({
                ...item,
                isRead:
                  true,
              })
            )
        );

        setUnreadCount(
          0
        );
      } catch {
        // Ignore update errors.
      }
    };

  const formatNotificationTime =
    (
      value:
        string
    ) => {
      if (
        !value
      ) {
        return "";
      }

      const date =
        new Date(
          value
        );

      if (
        Number.isNaN(
          date.getTime()
        )
      ) {
        return "";
      }

      return date.toLocaleString();
    };

  // ============================================================
  // PROFILE
  // ============================================================

  const loadProfileIfNeeded = async () => {
      if (
        !supplier &&
        !profileLoading
      ) {
        try {
          setProfileLoading(
            true
          );

          const data =
            await getMySupplier();

          setSupplier(
            data
          );
        } catch {
          setSupplier(
            null
          );
        } finally {
          setProfileLoading(
            false
          );
        }
      }
  };

  const handleProfileClick = () => {
    if (!isVendor) return;
    if (profilePinnedRef.current) {
      profilePinnedRef.current = false;
      setProfileOpen(false);
      return;
    }
    profilePinnedRef.current = true;
    notificationPinnedRef.current = false;
    setNotificationOpen(false);
    setProfileOpen(true);
    if (!profileOpen) void loadProfileIfNeeded();
  };

  const openNotificationsOnHover = () => {
    if (notificationOpen) return;
    profilePinnedRef.current = false;
    setProfileOpen(false);
    setNotificationOpen(true);
    void loadNotifications();
  };

  const openProfileOnHover = () => {
    if (!isVendor || profileOpen) return;
    notificationPinnedRef.current = false;
    setNotificationOpen(false);
    setProfileOpen(true);
    void loadProfileIfNeeded();
  };

  const closeNotificationsOnLeave = () => {
    if (!notificationPinnedRef.current) setNotificationOpen(false);
  };

  const closeProfileOnLeave = () => {
    if (!profilePinnedRef.current) setProfileOpen(false);
  };

  // ============================================================
  // RENDER
  // ============================================================

  return (
    <div
      className={`portal-shell ${sidebarHovered ? "sidebar-pinned-open" : "sidebar-pinned-closed"} ${mobileSidebarOpen ? "mobile-menu-open" : ""}`}
    >
      <aside
        className={`portal-sidebar ${sidebarExpanded ? "expanded" : "collapsed"} ${mobileSidebarOpen ? "mobile-open" : ""}`}
        onMouseEnter={() => setSidebarHovered(true)}
        onMouseLeave={() => setSidebarHovered(false)}
      >
        <div className="pc-brand">
          <img
            src="/pakistan-cables-logo.png"
            alt="Pakistan Cables"
          />

          <div>
            <strong>
              Pakistan Cables
            </strong>

            <span>
              Business Partner&apos;s Portal
            </span>
          </div>
        </div>

        <nav aria-label="Portal navigation">
          {items.map(
            ([
              to,
              label,
              icon,
            ]) => (
              <NavLink
                key={
                  to
                }
                to={
                  to
                }
                end
                title={
                  sidebarExpanded
                    ? undefined
                    : label
                }
                onClick={() =>
                  setMobileSidebarOpen(
                    false
                  )
                }
                className={({
                  isActive,
                }) =>
                  isActive
                    ? "side-link active"
                    : "side-link"
                }
              >
                <Icon
                  name={
                    icon
                  }
                />

                <span>
                  {label}
                </span>
              </NavLink>
            )
          )}
        </nav>

        <button
          type="button"
          className="side-link side-logout"
          title={
            sidebarExpanded
              ? undefined
              : "Logout"
          }
          onClick={() => {
            setMobileSidebarOpen(
              false
            );

            logout();

            navigate(
              "/login"
            );
          }}
        >
          <Icon
            name="logout"
          />

          <span>
            Logout
          </span>
        </button>
      </aside>

      {mobileSidebarOpen && (
        <button
          type="button"
          className="mobile-sidebar-backdrop"
          aria-label="Close navigation menu"
          onClick={() =>
            setMobileSidebarOpen(
              false
            )
          }
        />
      )}

      <section className="portal-main">
        <header className="portal-topbar">
          <div className="portal-topbar-left">
            <button
              type="button"
              className="mobile-menu-toggle"
              aria-label={
                mobileSidebarOpen
                  ? "Close navigation menu"
                  : "Open navigation menu"
              }
              aria-expanded={
                mobileSidebarOpen
              }
              onClick={() => {
                setNotificationOpen(
                  false
                );
                setProfileOpen(
                  false
                );
                setMobileSidebarOpen(
                  (current) =>
                    !current
                );
              }}
            >
              <span />
              <span />
              <span />
            </button>

            <div className="portal-topbar-title">
              <h1>
              {isVendor
                ? "Dashboard"
                : isAdmin
                  ? "Administration"
                  : isFinance
                    ? "Finance / AP Dashboard"
                    : isSupplyChain
                      ? "Supply Chain Dashboard"
                      : "Internal Portal"}
            </h1>

              <p>
                Welcome back,{" "}
                {user.fullName}.
              </p>
            </div>
          </div>

          <div className="top-actions">
            <span id="topbar-extra" className="topbar-extra" />
            {isVendor && <span className="data-from no-initcap">Data from <strong>{formatPakistanFiscalWindowStart()}</strong></span>}
            <LastUpdated />
            <span className="role-pill">
              {user.userType}
            </span>


            <div
              className="notification-wrapper"
              onMouseEnter={openNotificationsOnHover}
              onMouseLeave={closeNotificationsOnLeave}
              ref={
                notificationRef
              }
            >
              <button
                type="button"
                className={`bell-btn ${
                  notificationOpen
                    ? "open"
                    : ""
                }`}
                onClick={
                  handleNotificationClick
                }
                aria-label="Notifications"
                aria-expanded={
                  notificationOpen
                }
              >
                <Icon
                  name="bell"
                />

                {unreadCount >
                  0 && (
                  <b>
                    {unreadCount >
                    99
                      ? "99+"
                      : unreadCount}
                  </b>
                )}
              </button>

              {notificationOpen && (
                <div className="notification-popup">
                  <div className="notification-popup-header">
                    <div>
                      <strong>
                        Notifications
                      </strong>

                      <span>
                        {unreadCount}{" "}
                        unread
                      </span>
                    </div>

                    {unreadCount >
                      0 && (
                      <button
                        type="button"
                        className="notification-mark-read"
                        onClick={
                          markAllRead
                        }
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  <div className="notification-popup-body">
                    {notificationLoading ? (
                      <div className="notification-empty">
                        Loading notifications...
                      </div>
                    ) : notifications.length ===
                      0 ? (
                      <div className="notification-empty">
                        No notifications yet.
                      </div>
                    ) : (
                      notifications.map(
                        (
                          notification
                        ) => (
                          <button
                            key={
                              notification.id
                            }
                            type="button"
                            className={`notification-item ${
                              notification.isRead
                                ? ""
                                : "unread"
                            }`}
                            onClick={() =>
                              markNotificationRead(
                                notification
                              )
                            }
                          >
                            <span className="notification-status-dot" />

                            <div className="notification-content">
                              <strong>
                                {
                                  notification.title
                                }
                              </strong>

                              <p>
                                {
                                  notification.message
                                }
                              </p>

                              <small>
                                {formatNotificationTime(
                                  notification.createdAt
                                )}
                              </small>
                            </div>
                          </button>
                        )
                      )
                    )}
                  </div>

                  <button
                    type="button"
                    className="notification-see-all"
                    onClick={() => {
                      setNotificationOpen(
                        false
                      );

                      navigate(
                        "/notifications"
                      );
                    }}
                  >
                    See All Notifications

                    <span>
                      <Icon name="arrow-right" size={14} />
                    </span>
                  </button>
                </div>
              )}
            </div>

            {isVendor ? (
              <UserMenu
                name={user.fullName}
                email={supplier?.email || user.email}
                role="Vendor"
                sectionTitle="Vendor Details"
                onOpen={() => void loadProfileIfNeeded()}
                onLogout={() => { logout(); navigate("/login"); }}
                links={[{ label: "My Invoices", icon: "invoice", to: "/invoices" }, { label: "Support", icon: "support", to: "/support" }]}
              >
                {profileLoading ? <p className="um-muted">Loading Vendor Profile...</p> : (
                  <div className="um-details">
                    <div className="um-detail"><span>Vendor Name</span><strong>{supplier?.vendorName || user.fullName || "-"}</strong></div>
                    <div className="um-detail"><span>Vendor ID</span><strong>{supplier?.vendorId || "-"}</strong></div>
                    <div className="um-detail"><span>Supplier No</span><strong>{supplier?.supplierNumber || "-"}</strong></div>
                    <div className="um-detail"><span>Site Code</span><strong>{supplier?.vendorSiteCode || "-"}</strong></div>
                    <div className="um-detail"><span>Operating Unit</span><strong>{supplier?.operatingUnit || "-"}</strong></div>
                    <div className="um-detail"><span>Phone</span><strong>{supplier?.phone || "-"}</strong></div>
                  </div>
                )}
              </UserMenu>
            ) : (
              <UserMenu name={user.fullName} email={user.email} role={user.userType} onLogout={() => { logout(); navigate("/login"); }} />
            )}
          </div>
        </header>

        <GlobalFilterBar />
        <div key={dataVersion} style={{ display: "contents" }}>
          <Outlet />
        </div>
      </section>
    </div>
  );
}

const STATUS_LABEL: Record<string, string> = { pending: "Pending For Approval", approved: "Approved", rejected: "Rejected", cancelled: "Cancelled", paid: "Paid" };
function GlobalFilterBar() {
  const gf = useGlobalFilter();
  const chips = [
    gf.status && { key: "status", label: "Status", value: STATUS_LABEL[gf.status] || gf.status },
    gf.vendor && { key: "vendor", label: "Vendor", value: gf.vendor },
    gf.po && { key: "po", label: "PO", value: gf.po },
    gf.age && { key: "age", label: "Waiting", value: AGE_BUCKETS.find((b) => b.key === gf.age)?.label || gf.age },
  ].filter(Boolean) as { key: string; label: string; value: string }[];
  if (!chips.length) return null;
  return <FilterChips chips={chips} onRemove={(k) => setGlobalFilter({ [k]: "" } as any)} onClear={clearGlobalFilter} />;
}
