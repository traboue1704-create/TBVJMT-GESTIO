import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity, Archive, ArrowDownRight, ArrowUpRight, BarChart3, Bell,
  Boxes, Check, ChevronDown, CircleDollarSign, ClipboardList, Clock3, Mail,
  Coffee, CreditCard, LayoutDashboard, LogOut, Menu, Package, Plus,
  Search, Settings, ShoppingBag, SlidersHorizontal, Table2, Tag,
  Trash2, TrendingUp, Users, Utensils, X, Edit3, Download
} from "lucide-react";
import { supabase } from "./lib/supabase";
import BeverageManagement from "./BeverageManagement";
let deferredPwaInstallPrompt = null;
let pwaWasInstalled = false;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    deferredPwaInstallPrompt = event;
    window.dispatchEvent(new Event("tbvjmt-install-ready"));
  });
  window.addEventListener("appinstalled", () => {
    pwaWasInstalled = true;
    deferredPwaInstallPrompt = null;
    window.dispatchEvent(new Event("tbvjmt-installed"));
  });
}



function BottleLogo({ size = 22 }) {
  return <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
    <path d="M12 39C22 51 43 43 53 29C58 22 57 15 53 11C54 22 43 31 31 34C22 37 16 37 12 35" stroke="#FF9A12" strokeWidth="5" strokeLinecap="round"/>
    <path d="M24 12V18L20 23V48C20 52 23 55 27 55H37C41 55 44 52 44 48V23L40 18V12" stroke="white" strokeWidth="3.5" strokeLinejoin="round"/>
    <path d="M25 10H39V16H25Z" fill="#FF8A00" stroke="white" strokeWidth="2"/>
    <path d="M25 26H39V47C39 49 38 50 36 50H28C26 50 25 49 25 47Z" fill="#F07808"/>
    <path d="M26 25H38" stroke="white" strokeWidth="2.5" strokeLinecap="round"/>
  </svg>;
}

const orderStatusLabel = (status) => ({
  pending: "En attente",
  preparing: "En préparation",
  ready: "Prête",
  served: "Servie",
  paid: "Payée",
  unpaid: "Non payée",
  cancelled: "Annulée"
}[String(status || "").toLowerCase()] || status || "Statut inconnu");
const money = (v) => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(Number(v || 0)) + " F";
const isFractionalUnit = (unit) => ["kg","g","gramme","grammes","l","litre","litres","ml","cl","m","metre","mètre"].includes(String(unit||"").trim().toLowerCase());
const dateLabel = (v) => new Intl.DateTimeFormat("fr-FR", { day:"2-digit", month:"short", year:"numeric" }).format(new Date(v));

function getSubscriptionReminder(maquis, warningDays=7, now=Date.now()) {
  if (!maquis || maquis.manual_suspended || warningDays < 1) return null;
  const isTrial = maquis.subscription_status === "trial";
  const isPaid = maquis.subscription_status === "active";
  if (!isTrial && !isPaid) return null;
  const endValue = isTrial ? maquis.trial_ends_at : maquis.paid_until;
  if (!endValue) return null;
  const endTime = new Date(endValue).getTime();
  if (!Number.isFinite(endTime) || endTime <= now) return null;
  const remainingDays = Math.ceil((endTime - now) / 86400000);
  if (remainingDays < 0 || remainingDays > warningDays) return null;
  return { remainingDays, endValue, isTrial };
}

function friendlyErrorMessage(error, fallback="Une erreur est survenue. Réessayez.") {
  const raw = String(error?.message || error || "").toLowerCase();
  const code = String(error?.code || "");
  if (/invalid login credentials|invalid email or password/.test(raw)) return "Adresse e-mail ou mot de passe incorrect.";
  if (/user already registered|already been registered|email.*already/.test(raw)) return "Cette adresse e-mail possède déjà un compte. Connectez-vous ou utilisez une autre adresse.";
  if (/password.*(at least|characters)|weak password/.test(raw)) return "Le mot de passe doit contenir au moins 8 caractères.";
  if (code === "23505" || /duplicate key|unique constraint/.test(raw)) return "Cette information existe déjà. Vérifiez le nom ou la référence saisie.";
  if (code === "23503" || /foreign key|violates.*constraint/.test(raw)) return "Cette opération est impossible car cet élément est encore utilisé ailleurs.";
  if (/row-level security|permission denied|not authorized|insufficient privilege/.test(raw)) return "Vous n'avez pas l'autorisation d'effectuer cette opération.";
  if (/network|failed to fetch|fetch failed|timeout/.test(raw)) return "Connexion impossible. Vérifiez votre Internet puis réessayez.";
  if (/insufficient stock|stock insuffisant/.test(raw)) return "Stock insuffisant pour cette opération. Vérifiez la quantité disponible.";
  if (/payment.*(exceed|greater)|amount.*(exceed|greater)/.test(raw)) return "Le montant du paiement dépasse le reste à payer.";
  return fallback;
}

async function fetchAllPages(queryFactory, pageSize=1000) {
  const rows=[];
  for(let from=0;;from+=pageSize) {
    const {data,error}=await queryFactory().range(from,from+pageSize-1);
    if(error) throw error;
    const page=data||[];
    rows.push(...page);
    if(page.length<pageSize) return rows;
  }
}

const nav = [
  { id:"overview", label:"Vue d'ensemble", icon:LayoutDashboard },
  { id:"products", label:"Produits", icon:Package },
  { id:"categories", label:"Catégories", icon:Tag },
  { id:"tables", label:"Tables", icon:Table2 },
  { id:"orders", label:"Commandes", icon:ClipboardList },
  { id:"payments", label:"Paiements", icon:CreditCard },
  { id:"stock", label:"Gestion du stock", icon:Boxes },
  { id:"beverages", label:"Boissons & fournisseurs", icon:Package },
  { id:"expenses", label:"Dépenses", icon:CircleDollarSign },
  { id:"staff", label:"Équipe", icon:Users },
  { id:"reports", label:"Rapports", icon:BarChart3 }
];

const TURNSTILE_SITE_KEY = "0x4AAAAAAGl_XQSMrRvJdIYd";

function TurnstileCaptcha({ siteKey, onToken, resetKey }) {
  const containerRef = useRef(null);
  useEffect(() => {
    let widgetId = null;
    let cancelled = false;
    let script = document.querySelector("script[data-turnstile-script]");
    const renderWidget = () => {
      if (cancelled || !containerRef.current || !window.turnstile) return;
      widgetId = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        callback: onToken,
        "expired-callback": () => onToken(""),
        "error-callback": () => onToken("")
      });
    };
    if (window.turnstile) renderWidget();
    else {
      if (!script) {
        script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.dataset.turnstileScript = "true";
        document.head.appendChild(script);
      }
      script.addEventListener("load", renderWidget);
    }
    return () => {
      cancelled = true;
      if (script) script.removeEventListener("load", renderWidget);
      if (widgetId !== null && window.turnstile) window.turnstile.remove(widgetId);
    };
  }, [siteKey, onToken, resetKey]);
  return <div ref={containerRef} aria-label="Vérification de sécurité Cloudflare" />;
}


function PwaInstallButton() {
  const [installPrompt, setInstallPrompt] = useState(deferredPwaInstallPrompt);
  const [isIos, setIsIos] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    const ua = window.navigator.userAgent || "";
    setInstalled(standalone || pwaWasInstalled);
    setIsIos(/iphone|ipad|ipod/i.test(ua) && !window.MSStream);
    setIsAndroid(/android/i.test(ua));
    const syncPrompt = () => setInstallPrompt(deferredPwaInstallPrompt);
    const onInstalled = () => { setInstalled(true); setInstallPrompt(null); };
    window.addEventListener("tbvjmt-install-ready", syncPrompt);
    window.addEventListener("tbvjmt-installed", onInstalled);
    return () => {
      window.removeEventListener("tbvjmt-install-ready", syncPrompt);
      window.removeEventListener("tbvjmt-installed", onInstalled);
    };
  }, []);
  async function installApp() {
    const promptEvent = deferredPwaInstallPrompt || installPrompt;
    if (promptEvent) {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      deferredPwaInstallPrompt = null;
      setInstallPrompt(null);
      if (choice?.outcome === "accepted") setInstalled(true);
      return;
    }
    if (isIos) window.alert("Pour installer TBVJMT GESTION sur iPhone ou iPad : ouvrez le menu Partager de Safari, puis choisissez « Sur l’écran d’accueil ».");
    else if (isAndroid) window.alert("Dans Chrome, ouvrez le menu ⋮ en haut à droite, puis choisissez « Installer l'application » ou « Ajouter à l'écran d'accueil ». Si cette option n'apparaît pas, vérifiez que Chrome est à jour.");
    else window.alert("Dans Chrome, ouvrez le menu ⋮ puis choisissez « Installer TBVJMT GESTION » ou « Installer cette page en tant qu'application ».");
  }
  if (installed) return null;
  return <button type="button" className="btn outline pwa-install-btn" onClick={installApp}><Download size={15}/> Installer l'application</button>;
}


function PwaInstallPrompt() {
  const [visible, setVisible] = useState(false);
  const [installPrompt, setInstallPrompt] = useState(deferredPwaInstallPrompt);
  const [isIos, setIsIos] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    const ua = window.navigator.userAgent || "";
    setInstalled(standalone || pwaWasInstalled);
    setIsIos(/iphone|ipad|ipod/i.test(ua) && !window.MSStream);
    setIsAndroid(/android/i.test(ua));
    const syncPrompt = () => setInstallPrompt(deferredPwaInstallPrompt);
    const onInstalled = () => { setInstalled(true); setVisible(false); setInstallPrompt(null); };
    window.addEventListener("tbvjmt-install-ready", syncPrompt);
    window.addEventListener("tbvjmt-installed", onInstalled);
    const dismissed = window.sessionStorage.getItem("tbvjmt-pwa-prompt-dismissed") === "1";
    const timer = window.setTimeout(() => {
      if (!standalone && !pwaWasInstalled && !dismissed) setVisible(true);
    }, 700);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("tbvjmt-install-ready", syncPrompt);
      window.removeEventListener("tbvjmt-installed", onInstalled);
    };
  }, []);

  function closePrompt() {
    window.sessionStorage.setItem("tbvjmt-pwa-prompt-dismissed", "1");
    setVisible(false);
  }

  async function installApp() {
    const promptEvent = deferredPwaInstallPrompt || installPrompt;
    if (promptEvent) {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      deferredPwaInstallPrompt = null;
      setInstallPrompt(null);
      if (choice?.outcome === "accepted") {
        setInstalled(true);
        setVisible(false);
      }
      return;
    }
    if (isIos) window.alert("Pour installer TBVJMT GESTION sur iPhone ou iPad : ouvrez le menu Partager de Safari, puis choisissez « Sur l’écran d’accueil ».");
    else if (isAndroid) window.alert("Dans Chrome, ouvrez le menu ⋮ en haut à droite, puis choisissez « Installer l'application » ou « Ajouter à l'écran d'accueil ».");
    else window.alert("Dans Chrome, ouvrez le menu ⋮ puis choisissez « Installer TBVJMT GESTION » ou « Installer cette page en tant qu'application ».");
  }

  if (!visible || installed) return null;
  return <div className="pwa-prompt-backdrop" role="dialog" aria-modal="true" aria-labelledby="pwa-prompt-title">
    <section className="pwa-prompt-card">
      <button type="button" className="pwa-prompt-close" aria-label="Fermer" onClick={closePrompt}><X size={19}/></button>
      <div className="pwa-prompt-icon"><Download size={25}/></div>
      <span className="eyebrow">ACCÈS RAPIDE</span>
      <h2 id="pwa-prompt-title">Installez TBVJMT GESTION</h2>
      <p>Ajoutez le logiciel à l’écran d’accueil de votre téléphone pour le retrouver facilement, comme une application.</p>
      {isIos && <small>Sur iPhone ou iPad : utilisez Partager puis « Sur l’écran d’accueil » dans Safari.</small>}
      <button type="button" className="btn primary full" onClick={installApp}>Installer l'application <Download size={16}/></button>
      <button type="button" className="pwa-prompt-later" onClick={closePrompt}>Plus tard</button>
    </section>
  </div>;
}

function AuthScreen() {
  const [mode, setMode] = useState("login");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaResetKey, setCaptchaResetKey] = useState(0);
  const [form, setForm] = useState({ email:"", password:"", business_name:"", owner_name:"", phone:"", address:"" });
  const update = (k,v) => setForm(p => ({...p,[k]:v}));

  async function submit(e) {
    e.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      if (!supabase) throw new Error("La connexion à Supabase n'est pas configurée.");
      if (!captchaToken) throw new Error("Veuillez terminer la vérification Cloudflare avant de continuer.");
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email: form.email.trim(),
          password: form.password,
          options: { captchaToken, emailRedirectTo: "https://tbvjmt-gestion.web.app", data: {
            business_name: form.business_name.trim(),
            owner_name: form.owner_name.trim(),
            phone: form.phone.trim(),
            address: form.address.trim()
          }}
        });
        if (error) throw error;
        setNotice("Compte créé. Vérifie ta boîte mail si Supabase demande une confirmation, puis connecte-toi.");
        setMode("login");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email:form.email.trim(), password:form.password, options: { captchaToken } });
        if (error) throw error;
      }
    } catch (e) { setError(friendlyErrorMessage(e, "Impossible de vous connecter. Vérifiez vos informations puis réessayez.")); }
    finally { setBusy(false); setCaptchaToken(""); setCaptchaResetKey(value => value + 1); }
  }

  return <main className="auth-shell">
    <section className="auth-art">
      <div className="brand-mark"><span className="brand-icon"><BottleLogo size={22}/></span><span>TBVJMT <b>GESTION</b></span></div>
      <div className="auth-copy">
        <span className="eyebrow">LA GESTION, ENFIN SIMPLIFIÉE</span>
        <h1>Votre maquis.<br/><em>Votre gestion.</em><br/>En toute simplicité.</h1>
        <p>Les outils essentiels pour piloter votre activité au même endroit.</p>
        <div className="auth-points"><span><Check size={16}/> Suivi des produits et du stock</span><span><Check size={16}/> Gestion des ventes et dépenses</span><span><Check size={16}/> Comptes propriétaires et employés</span></div>
      </div>
      <div className="art-footer">TBVJMT GESTION <span>•</span> Côte d'Ivoire</div>
    </section>
    <section className="auth-panel">
      <PwaInstallPrompt/><div className="mobile-brand-row"><div className="mobile-brand"><span className="brand-icon"><BottleLogo size={20}/></span> TBVJMT <b>GESTION</b></div></div>
      <div className="auth-card">
        <span className="eyebrow">{mode === "login" ? "BON RETOUR" : "BIENVENUE"}</span>
        <h2>{mode === "login" ? "Connectez-vous" : "Créez votre espace"}</h2>
        <p className="muted">{mode === "login" ? "Accédez à votre espace de gestion." : "Inscrivez votre maquis pour démarrer votre essai."}</p>
        {new URLSearchParams(window.location.search).has("invite") && <div className="alert success">Invitation détectée. Utilisez l'adresse e-mail qui a reçu cette invitation. Après inscription, vérifiez votre boîte mail pour activer votre accès.</div>}
        {error && <div className="alert error">{error}</div>}
        {notice && <div className="alert success">{notice}</div>}
        <form onSubmit={submit} className="form-stack">
          {mode === "signup" && <>
            <Field label="Nom du maquis" value={form.business_name} onChange={v=>update("business_name",v)} placeholder="Ex. Le Coin Gourmand" required/>
            <Field label="Nom du propriétaire" value={form.owner_name} onChange={v=>update("owner_name",v)} placeholder="Votre nom" required/>
            <Field label="Téléphone" value={form.phone} onChange={v=>update("phone",v)} placeholder="07 00 00 00 00"/>
            <Field label="Adresse du maquis" value={form.address} onChange={v=>update("address",v)} placeholder="Commune, quartier"/>
          </>}
          <Field label="Adresse e-mail" type="email" value={form.email} onChange={v=>update("email",v)} placeholder="vous@exemple.com" required/>
          <Field label="Mot de passe" type="password" value={form.password} onChange={v=>update("password",v)} placeholder="Au moins 8 caractères" minLength={8} autoComplete={mode==="login"?"current-password":"new-password"} hint="8 caractères minimum." required/>
          <div className="turnstile-box"><TurnstileCaptcha siteKey={TURNSTILE_SITE_KEY} onToken={setCaptchaToken} resetKey={captchaResetKey}/></div>
          <button className="btn primary full" disabled={busy}>{busy ? "Veuillez patienter…" : mode === "login" ? "Se connecter" : "Créer mon compte"} <ArrowUpRight size={17}/></button>
        </form>
        <div className="auth-switch">{mode === "login" ? "Vous n'avez pas encore de compte ?" : "Vous avez déjà un compte ?"} <button onClick={()=>{setMode(mode==="login"?"signup":"login");setError("");setNotice("");setCaptchaToken("");setCaptchaResetKey(value=>value+1);}}>{mode==="login"?"Créer un compte":"Se connecter"}</button></div>
      </div>
      <div className="auth-bottom">En continuant, vous acceptez les conditions d'utilisation du service.</div>
    </section>
  </main>;
}

function Field({label,value,onChange,type="text",placeholder="",required=false,min,step,max,hint,minLength,maxLength,autoComplete,inputMode}) {
  return <label className="field"><span>{label}</span><input type={type} value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder} required={required} min={min} step={step} max={max} minLength={minLength} maxLength={maxLength} autoComplete={autoComplete} inputMode={inputMode}/>{hint&&<small className="form-hint">{hint}</small>}</label>;
}

export default function App() {
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [maquis, setMaquis] = useState(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [adminMaquis, setAdminMaquis] = useState([]);
  const [platformSettings, setPlatformSettings] = useState({subscription_warning_days:7});
  const [staff, setStaff] = useState(null);
  const [staffMembers, setStaffMembers] = useState([]);
  const [staffInvitations, setStaffInvitations] = useState([]);
  const [inviteForm, setInviteForm] = useState({email:"",full_name:"",role:"server"});
  const [inviteLink, setInviteLink] = useState("");
  const [page, setPage] = useState("overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState("");
  const [products, setProducts] = useState([]);
  const [promotions, setPromotions] = useState([]);
  const [packagings, setPackagings] = useState([]);
  const [categories, setCategories] = useState([]);
  const [orders, setOrders] = useState([]);
  const [ordersHasMore, setOrdersHasMore] = useState(false);
  const [ordersLoadingMore, setOrdersLoadingMore] = useState(false);
  const [expenses, setExpenses] = useState([]);
  const [expensesHasMore, setExpensesHasMore] = useState(false);
  const [expensesLoadingMore, setExpensesLoadingMore] = useState(false);
  const [tables, setTables] = useState([]);
  const [payments, setPayments] = useState([]);
  const [paymentsHasMore, setPaymentsHasMore] = useState(false);
  const [paymentsLoadingMore, setPaymentsLoadingMore] = useState(false);
  const [stockMovements, setStockMovements] = useState([]);
  const [stockMovementsHasMore, setStockMovementsHasMore] = useState(false);
  const [stockMovementsLoadingMore, setStockMovementsLoadingMore] = useState(false);
  const [stockForm, setStockForm] = useState({product_id:"",movement_type:"in",quantity:"",unit_cost:"",reason:""});
  const [reportPeriod, setReportPeriod] = useState("month");
  const [reportLoading, setReportLoading] = useState(false);
  const [reportData, setReportData] = useState({orders:[],payments:[],expenses:[],items:[]});
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState("");
  const [modalError, setModalError] = useState("");
  const [editing, setEditing] = useState(null);
  const [productForm, setProductForm] = useState({name:"",category_id:"",sku:"",unit:"unité",sale_price:"",cost_price:"",stock_quantity:"0",low_stock_threshold:"0",track_stock:true});
  const [categoryName, setCategoryName] = useState("");
  const [expenseForm, setExpenseForm] = useState({title:"",category:"Autre",amount:"",expense_date:new Date().toISOString().slice(0,10),description:""});
  const [tableForm, setTableForm] = useState({table_name:"",capacity:"4"});
  const [editingTable, setEditingTable] = useState(null);
  const [paymentForm, setPaymentForm] = useState({order_id:"",amount:"",payment_method:"cash",reference:""});
  const [settingsForm, setSettingsForm] = useState({business_name:"",owner_name:"",phone:"",address:""});
  const [passwordForm, setPasswordForm] = useState({password:"",confirmation:""});
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);

  useEffect(() => {
    if (!supabase) { setAuthLoading(false); return; }
    supabase.auth.getSession().then(({data})=>{setSession(data.session);setAuthLoading(false);});
    const { data:{subscription} } = supabase.auth.onAuthStateChange((_event,s)=>setSession(s));
    return ()=>subscription.unsubscribe();
  }, []);

  useEffect(() => { if (session?.user) loadWorkspace(); else {setMaquis(null);setStaff(null);setStaffMembers([]);setStaffInvitations([]);} }, [session?.user?.id, session?.user?.email_confirmed_at]);
  useEffect(() => { if (page==="reports" && maquis?.id) loadReports(reportPeriod); }, [page, reportPeriod, maquis?.id]);
  useEffect(() => { setModalError(""); }, [modal]);
  useEffect(() => {
    if (!maquis) return;
    setSettingsForm({business_name:maquis.business_name||"",owner_name:maquis.owner_name||"",phone:maquis.phone||"",address:maquis.address||""});
  }, [maquis?.id,maquis?.business_name,maquis?.owner_name,maquis?.phone,maquis?.address]);

  async function loadWorkspace() {
    setLoading(true);
    try {
      const uid = session.user.id;
      const adminCheck = await supabase.rpc("is_super_admin");
      if (adminCheck.error) throw adminCheck.error;
      const {data: platformSettingsRow, error: platformSettingsError} = await supabase
        .from("platform_settings")
        .select("subscription_warning_days")
        .eq("id", true)
        .maybeSingle();
      if (platformSettingsError) throw platformSettingsError;
      setPlatformSettings({subscription_warning_days:platformSettingsRow?.subscription_warning_days ?? 7});
      if (adminCheck.data === true) {
        // Afficher immédiatement l'espace admin après validation du rôle.
        // Le chargement de la liste des maquis ne doit pas bloquer l'accès au panneau.
        setIsSuperAdmin(true);
        const {data: allMaquis, error: adminListError} = await supabase
          .from("maquis")
          .select("id,business_name,owner_name,phone,address,subscription_status,trial_started_at,trial_ends_at,paid_until,manual_suspended,created_at")
          .order("created_at", {ascending:false});
        if (adminListError) {
          console.error("Chargement de la liste des maquis impossible :", adminListError);
          setAdminMaquis([]);
        } else {
          setAdminMaquis(allMaquis || []);
        }
        setMaquis(null);
        setStaff(null);
        return;
      }
      setIsSuperAdmin(false);
      setAdminMaquis([]);
      const inviteToken = new URLSearchParams(window.location.search).get("invite");
      if (inviteToken) {
        const {error: inviteError} = await supabase.rpc("accept_staff_invitation", {p_token:inviteToken});
        if (inviteError) throw inviteError;
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete("invite");
        window.history.replaceState({}, "", cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
        notify("Invitation acceptée. Bienvenue dans l'équipe !");
      }
      let {data: owned, error: ownerErr} = await supabase.from("maquis").select("*").eq("owner_user_id",uid).maybeSingle();
      if (ownerErr) throw ownerErr;
      let member = null;
      if (!owned) {
        const {data:m, error:e} = await supabase.from("staff_members").select("maquis_id,full_name,role,active").eq("user_id",uid).eq("active",true).maybeSingle();
        if (e) throw e;
        member = m;
        if (member) {
          const {data:b,error:be} = await supabase.from("maquis").select("*").eq("id",member.maquis_id).single();
          if (be) throw be;
          owned = b;
        }
      }
      if (!owned) throw new Error("Aucun maquis associé à ce compte. Si vous êtes employé, vérifiez que votre invitation a été acceptée.");
      setMaquis(owned); setStaff(member);
      await loadData(owned.id);
      if (!member) await loadStaffData(owned.id);
      else { setStaffMembers([]); setStaffInvitations([]); }
    } catch(e) { notifyError(e, "Impossible de charger votre espace."); }
    finally { setLoading(false); }
  }

  async function loadReports(period=reportPeriod) {
    if (!maquis?.id) return;
    setReportLoading(true);
    const now=new Date();
    const start=new Date(now);
    if(period==="week") start.setDate(start.getDate()-6);
    else if(period==="month") start.setDate(1);
    else start.setMonth(0,1);
    start.setHours(0,0,0,0);
    const endExclusive=new Date(now);
    endExclusive.setHours(24,0,0,0);
    const startIso=start.toISOString();
    const endIso=endExclusive.toISOString();
    const startDate=start.toISOString().slice(0,10);
    const endDate=now.toISOString().slice(0,10);
    try {
      const [orders,payments,expenses,items]=await Promise.all([
        fetchAllPages(()=>supabase.from("orders").select("id,order_number,total,status,created_at").eq("maquis_id",maquis.id).gte("created_at",startIso).lt("created_at",endIso).order("created_at",{ascending:true}).order("id",{ascending:true})),
        fetchAllPages(()=>supabase.from("payments").select("id,amount,payment_method,paid_at").eq("maquis_id",maquis.id).gte("paid_at",startIso).lt("paid_at",endIso).order("paid_at",{ascending:true}).order("id",{ascending:true})),
        fetchAllPages(()=>supabase.from("expenses").select("id,title,category,amount,expense_date").eq("maquis_id",maquis.id).gte("expense_date",startDate).lte("expense_date",endDate).order("expense_date",{ascending:true}).order("id",{ascending:true})),
        fetchAllPages(()=>supabase.from("order_items").select("id,order_id,product_name,quantity,line_total,created_at").eq("maquis_id",maquis.id).gte("created_at",startIso).lt("created_at",endIso).order("created_at",{ascending:true}).order("id",{ascending:true}))
      ]);
      setReportData({orders,payments,expenses,items});
    } catch(error) { notifyError(error, "Impossible de charger les rapports."); }
    finally { setReportLoading(false); }
  }

  async function loadStaffData(id=maquis?.id) {
    if (!id) return;
    const [members, invitations] = await Promise.all([
      supabase.from("staff_members").select("id,user_id,full_name,role,active,created_at").eq("maquis_id",id).order("created_at",{ascending:false}),
      supabase.from("staff_invitations").select("id,email,full_name,role,status,expires_at,created_at").eq("maquis_id",id).order("created_at",{ascending:false})
    ]);
    if (members.error) throw members.error;
    if (invitations.error) throw invitations.error;
    setStaffMembers(members.data||[]);
    setStaffInvitations(invitations.data||[]);
  }

  async function createStaffInvitation(e) {
    e.preventDefault();
    const email=inviteForm.email.trim().toLowerCase();
    const fullName=inviteForm.full_name.trim();
    if (!email || !fullName) return notifyFormError("Renseignez le nom et l'adresse e-mail.");
    try {
      const {data,error}=await supabase.rpc("create_staff_invitation",{
        p_maquis_id:maquis.id,p_email:email,p_full_name:fullName,p_role:inviteForm.role
      });
      if(error) throw error;
      const invitation=Array.isArray(data)?data[0]:data;
      if(!invitation?.invitation_token) throw new Error("L'invitation a été créée, mais le lien n'a pas pu être récupéré.");
      const url=new URL(window.location.href);
      url.searchParams.set("invite",invitation.invitation_token);
      setInviteLink(url.toString());
      setInviteForm({email:"",full_name:"",role:"server"});
      await loadStaffData();
      notify("Invitation créée. Partagez le lien avec l'employé.");
    } catch(error) { notifyError(error, "Impossible de créer l'invitation."); }
  }

  async function copyInviteLink() {
    if (!inviteLink) return;
    try { await navigator.clipboard.writeText(inviteLink); notify("Lien copié. Vous pouvez l'envoyer par WhatsApp."); }
    catch { notify("Copie impossible sur cet appareil. Sélectionnez le lien pour le copier."); }
  }

  async function toggleStaffMember(person) {
    const nextActive=!person.active;
    if(!window.confirm((nextActive?"Réactiver":"Désactiver")+" l'accès de "+person.full_name+" ?")) return;
    const {error}=await supabase.from("staff_members").update({active:nextActive}).eq("id",person.id).eq("maquis_id",maquis.id);
    if(error) notifyError(error);
    else { notify(nextActive?"Accès réactivé.":"Accès désactivé."); await loadStaffData(); }
  }

  async function revokeStaffInvitation(invitation) {
    if(!window.confirm("Annuler l'invitation envoyée à "+invitation.email+" ?")) return;
    const {error}=await supabase.from("staff_invitations").update({status:"revoked"}).eq("id",invitation.id).eq("maquis_id",maquis.id);
    if(error) notifyError(error);
    else { notify("Invitation annulée."); await loadStaffData(); }
  }

  async function changeStaffRole(person, role) {
    if (role===person.role) return;
    const {error}=await supabase.from("staff_members").update({role}).eq("id",person.id).eq("maquis_id",maquis.id);
    if(error) notifyError(error);
    else { notify("Rôle de "+person.full_name+" mis à jour."); await loadStaffData(); }
  }

  async function loadData(id=maquis?.id) {
    if (!id) return;
    const [p,c,o,x,t,pay,sm,pr,pk] = await Promise.all([
      supabase.from("products").select("*").eq("maquis_id",id).order("name"),
      supabase.from("product_categories").select("*").eq("maquis_id",id).order("name"),
      supabase.from("orders").select("id,order_number,order_type,customer_name,total,status,created_at").eq("maquis_id",id).order("created_at",{ascending:false}).order("id",{ascending:false}).range(0,19),
      supabase.from("expenses").select("id,title,amount,expense_date,category").eq("maquis_id",id).order("expense_date",{ascending:false}).order("id",{ascending:false}).range(0,19),
      supabase.from("restaurant_tables").select("id,table_name,status,capacity").eq("maquis_id",id).order("table_name"),
      supabase.from("payments").select("id,order_id,amount,payment_method,reference,paid_at").eq("maquis_id",id).order("paid_at",{ascending:false}).order("id",{ascending:false}).range(0,19),
      supabase.from("stock_movements").select("id,product_id,movement_type,quantity,unit_cost,reason,created_at").eq("maquis_id",id).order("created_at",{ascending:false}).order("id",{ascending:false}).range(0,19),
      supabase.from("product_promotions").select("*").eq("maquis_id",id).eq("active",true),
      supabase.from("product_packagings").select("*").eq("maquis_id",id).eq("active",true)
    ]);
    for (const r of [p,c,o,x,t,pay,sm,pr,pk]) if (r.error) throw r.error;
    setProducts(p.data||[]); setPromotions(pr.data||[]); setPackagings(pk.data||[]); setCategories(c.data||[]); setOrders(o.data||[]); setOrdersHasMore((o.data||[]).length===20); setExpenses(x.data||[]); setExpensesHasMore((x.data||[]).length===20); setTables(t.data||[]); setPayments(pay.data||[]); setPaymentsHasMore((pay.data||[]).length===20); setStockMovements(sm.data||[]); setStockMovementsHasMore((sm.data||[]).length===20);
  }

  async function loadMoreOrders() {
    if (!maquis?.id || ordersLoadingMore || !ordersHasMore) return;
    setOrdersLoadingMore(true);
    try {
      const {data,error}=await supabase.from("orders").select("id,order_number,order_type,customer_name,total,status,created_at").eq("maquis_id",maquis.id).order("created_at",{ascending:false}).order("id",{ascending:false}).range(orders.length,orders.length+19);
      if(error) throw error;
      setOrders(current=>[...current,...(data||[])]);
      setOrdersHasMore((data||[]).length===20);
    } catch(error) { notifyError(error, "Impossible de charger les commandes suivantes."); }
    finally { setOrdersLoadingMore(false); }
  }

  async function loadMoreStockMovements() {
    if (!maquis?.id || stockMovementsLoadingMore || !stockMovementsHasMore) return;
    setStockMovementsLoadingMore(true);
    try {
      const {data,error}=await supabase.from("stock_movements").select("id,product_id,movement_type,quantity,unit_cost,reason,created_at").eq("maquis_id",maquis.id).order("created_at",{ascending:false}).order("id",{ascending:false}).range(stockMovements.length,stockMovements.length+19);
      if(error) throw error;
      setStockMovements(current=>[...current,...(data||[])]);
      setStockMovementsHasMore((data||[]).length===20);
    } catch(error) { notifyError(error, "Impossible de charger les mouvements suivants."); }
    finally { setStockMovementsLoadingMore(false); }
  }
  async function loadMoreExpenses() {
    if (!maquis?.id || expensesLoadingMore || !expensesHasMore) return;
    setExpensesLoadingMore(true);
    try {
      const {data,error}=await supabase.from("expenses").select("id,title,amount,expense_date,category").eq("maquis_id",maquis.id).order("expense_date",{ascending:false}).order("id",{ascending:false}).range(expenses.length,expenses.length+19);
      if(error) throw error;
      setExpenses(current=>[...current,...(data||[])]);
      setExpensesHasMore((data||[]).length===20);
    } catch(error) { notifyError(error, "Impossible de charger les dépenses suivantes."); }
    finally { setExpensesLoadingMore(false); }
  }

  async function loadMorePayments() {
    if (!maquis?.id || paymentsLoadingMore || !paymentsHasMore) return;
    setPaymentsLoadingMore(true);
    try {
      const {data,error}=await supabase.from("payments").select("id,order_id,amount,payment_method,reference,paid_at").eq("maquis_id",maquis.id).order("paid_at",{ascending:false}).order("id",{ascending:false}).range(payments.length,payments.length+19);
      if(error) throw error;
      setPayments(current=>[...current,...(data||[])]);
      setPaymentsHasMore((data||[]).length===20);
    } catch(error) { notifyError(error, "Impossible de charger les paiements suivants."); }
    finally { setPaymentsLoadingMore(false); }
  }

  function notify(msg) { setToast(msg); window.clearTimeout(notify.timer); notify.timer=window.setTimeout(()=>setToast(""),4200); }
  function notifyError(error, fallback) {
    console.error("Erreur applicative :", error);
    const message = friendlyErrorMessage(error, fallback);
    if (modal) setModalError(message);
    else notify(message);
  }
  function notifyFormError(message) {
    if (modal) setModalError(message);
    else notify(message);
  }
  async function saveSettings(e) {
    e.preventDefault();
    if (!maquis?.id || staff) return;
    const values={business_name:settingsForm.business_name.trim(),owner_name:settingsForm.owner_name.trim(),phone:settingsForm.phone.trim()||null,address:settingsForm.address.trim()||null};
    if (!values.business_name || !values.owner_name) return notify("Le nom du maquis et le nom du propriétaire sont obligatoires.");
    setSettingsSaving(true);
    try {
      const {error}=await supabase.from("maquis").update(values).eq("id",maquis.id);
      if(error) throw error;
      setMaquis(current=>({...current,...values}));
      notify("Les informations du maquis ont été mises à jour.");
    } catch(error) { notifyError(error,"Impossible d’enregistrer les paramètres du maquis."); }
    finally { setSettingsSaving(false); }
  }
  async function changePassword(e) {
    e.preventDefault();
    if(passwordForm.password.length<8) return notify("Le nouveau mot de passe doit contenir au moins 8 caractères.");
    if(passwordForm.password!==passwordForm.confirmation) return notify("Les deux mots de passe ne correspondent pas.");
    setPasswordSaving(true);
    try {
      const {error}=await supabase.auth.updateUser({password:passwordForm.password});
      if(error) throw error;
      setPasswordForm({password:"",confirmation:""});
      notify("Votre mot de passe a été modifié.");
    } catch(error) { notifyError(error,"Impossible de modifier le mot de passe. Reconnectez-vous puis réessayez."); }
    finally { setPasswordSaving(false); }
  }
  async function signOut() { await supabase.auth.signOut(); setPage("overview"); setIsSuperAdmin(false); setAdminMaquis([]); }

  async function updateAdminMaquis(maquisId, changes) {
    try {
      const {error} = await supabase.from("maquis").update(changes).eq("id",maquisId);
      if (error) throw error;
      const {data,error:readError} = await supabase
        .from("maquis")
        .select("id,business_name,owner_name,phone,address,subscription_status,trial_started_at,trial_ends_at,paid_until,manual_suspended,created_at")
        .order("created_at", {ascending:false});
      if (readError) throw readError;
      setAdminMaquis(data || []);
      notify("Abonnement du maquis mis à jour.");
      return true;
    } catch(error) {
      notifyError(error, "Impossible de modifier cet abonnement.");
      return false;
    }
  }

  async function updatePlatformSettings(warningDays) {
    if (!Number.isInteger(warningDays) || warningDays < 1 || warningDays > 365) {
      notify("Choisis un délai compris entre 1 et 365 jours.");
      return false;
    }
    try {
      const {data,error} = await supabase.from("platform_settings")
        .update({subscription_warning_days:warningDays,updated_by:session.user.id})
        .eq("id",true)
        .select("subscription_warning_days")
        .single();
      if (error) throw error;
      setPlatformSettings({subscription_warning_days:data.subscription_warning_days});
      notify("Paramètres de la plateforme enregistrés.");
      return true;
    } catch(error) {
      notifyError(error,"Impossible d'enregistrer les paramètres de la plateforme.");
      return false;
    }
  }

  const isOwner = !staff;
  const rolePages = {
    manager: ["overview","products","categories","tables","orders","payments","stock","beverages","expenses","reports"],
    server: ["overview","tables","orders"],
    cashier: ["overview","orders","payments"],
    stock_manager: ["overview","products","stock","beverages"]
  };
  const allowedNav = nav.filter(n => isOwner
    ? true
    : (rolePages[staff?.role] || ["overview"]).includes(n.id)
  );
  useEffect(() => {
    if (maquis && !(page === "settings" && isOwner) && !allowedNav.some(item => item.id === page)) setPage("overview");
  }, [page, maquis?.id, staff?.role]);
  const todayOrders = useMemo(()=>orders.filter(o=>new Date(o.created_at).toDateString()===new Date().toDateString()),[orders]);
  const todayTotal = todayOrders.reduce((s,o)=>s+Number(o.total||0),0);
  const lowStock = products.filter(p=>p.track_stock && Number(p.stock_quantity)<=Number(p.low_stock_threshold));
  const filteredProducts = products.filter(p => `${p.name} ${p.sku||""}`.toLowerCase().includes(search.toLowerCase()));

  async function createOrder(order) {
    const discount=Number(order.discount||0);
    if(!Number.isFinite(discount)||discount<0||!Number.isInteger(discount)) { notify("La remise doit être un montant positif ou nul en FCFA, sans décimales."); return false; }
    try {
      const { data, error } = await supabase.rpc("create_maquis_order", {
        p_maquis_id: maquis.id,
        p_items: order.items,
        p_order_type: order.order_type,
        p_table_id: order.table_id || null,
        p_customer_name: order.customer_name || null,
        p_customer_phone: order.customer_phone || null,
        p_notes: order.notes || null,
        p_discount: Number(order.discount || 0)
      });
      if (error) throw error;
      await loadData();
      notify(`Commande enregistrée (#${String(data).slice(0,8)}). Le stock a été mis à jour.`);
      return true;
    } catch (e) {
      notifyError(e, "Impossible d'enregistrer la commande.");
      return false;
    }
  }

  async function saveProduct(e) {
    e.preventDefault();
    const salePrice=Number(productForm.sale_price), costPrice=Number(productForm.cost_price||0);
    const stockQuantity=Number(productForm.stock_quantity||0), threshold=Number(productForm.low_stock_threshold||0);
    const fractional=isFractionalUnit(productForm.unit);
    if(!productForm.name.trim()) return notifyFormError("Indiquez le nom du produit.");
    if(productForm.sale_price===""||!Number.isFinite(salePrice)||salePrice<=0||!Number.isInteger(salePrice)) return notify("Le prix de vente doit être un montant positif en FCFA, sans décimales.");
    if(!Number.isFinite(costPrice)||costPrice<0||!Number.isInteger(costPrice)) return notify("Le prix d'achat doit être un montant positif ou nul en FCFA, sans décimales.");
    if(!Number.isFinite(stockQuantity)||stockQuantity<0||(!fractional&&!Number.isInteger(stockQuantity))) return notify(fractional?"La quantité en stock doit être positive ou nulle.":"La quantité en stock doit être un nombre entier positif ou nul pour cette unité.");
    if(!Number.isFinite(threshold)||threshold<0||(!fractional&&!Number.isInteger(threshold))) return notify("Le seuil d'alerte doit être positif ou nul et respecter l'unité du produit.");
    const payload = {
      maquis_id:maquis.id, name:productForm.name.trim(), category_id:productForm.category_id||null,
      sku:productForm.sku.trim()||null, unit:productForm.unit||"unité",
      sale_price:salePrice, cost_price:costPrice,
      stock_quantity:stockQuantity, low_stock_threshold:threshold,
      track_stock:productForm.track_stock
    };
    try {
      const q = editing ? supabase.from("products").update(payload).eq("id",editing.id).eq("maquis_id",maquis.id) : supabase.from("products").insert(payload);
      const {error}=await q; if(error) throw error;
      setModal("");setEditing(null);notify(editing?"Produit modifié.":"Produit ajouté.");await loadData();
    } catch(e){notifyError(e, "Impossible d'enregistrer les modifications.");}
  }
  function openProduct(product=null) {
    setEditing(product);
    setProductForm(product ? {
      name:product.name,category_id:product.category_id||"",sku:product.sku||"",unit:product.unit||"unité",
      sale_price:String(product.sale_price),cost_price:String(product.cost_price),stock_quantity:String(product.stock_quantity),
      low_stock_threshold:String(product.low_stock_threshold),track_stock:product.track_stock
    } : {name:"",category_id:"",sku:"",unit:"unité",sale_price:"",cost_price:"",stock_quantity:"0",low_stock_threshold:"0",track_stock:true});
    setModal("product");
  }
  async function setProductActive(p) {
    const nextActive=!p.active;
    const action=nextActive?"réactiver":"désactiver";
    if(!window.confirm(`Voulez-vous ${action} le produit « ${p.name} » ? Son historique sera conservé.`)) return;
    const {error}=await supabase.from("products").update({active:nextActive}).eq("id",p.id).eq("maquis_id",maquis.id);
    if(error) notifyError(error);
    else {notify(nextActive?"Produit réactivé.":"Produit désactivé. Son historique est conservé.");await loadData();}
  }
  async function addCategory(e) {
    e.preventDefault();
    const {error}=await supabase.from("product_categories").insert({maquis_id:maquis.id,name:categoryName.trim()});
    if(error) notifyError(error); else {setCategoryName("");setModal("");notify("Catégorie ajoutée.");loadData();}
  }
  async function deleteCategory(c) {
    if(!window.confirm(`Supprimer la catégorie « ${c.name} » ?`)) return;
    const {error}=await supabase.from("product_categories").delete().eq("id",c.id).eq("maquis_id",maquis.id);
    if(error) notifyError(error); else {notify("Catégorie supprimée.");loadData();}
  }

  async function saveExpense(e) {
    e.preventDefault();
    const amount=Number(expenseForm.amount);
    if (!expenseForm.title.trim() || expenseForm.amount==="" || !Number.isFinite(amount) || amount<=0 || !Number.isInteger(amount)) return notifyFormError("Indiquez un libellé et un montant positif en FCFA, sans décimales.");
    const {error}=await supabase.from("expenses").insert({maquis_id:maquis.id,title:expenseForm.title.trim(),category:expenseForm.category,amount,expense_date:expenseForm.expense_date,description:expenseForm.description.trim()||null,recorded_by:session.user.id});
    if(error) return notifyError(error);
    setModal("");setExpenseForm({title:"",category:"Autre",amount:"",expense_date:new Date().toISOString().slice(0,10),description:""});
    notify("Dépense enregistrée.");await loadData();
  }
  async function saveTable(e) {
    e.preventDefault();
    const capacity=Number(tableForm.capacity);
    const name=tableForm.table_name.trim();
    if(!name||!Number.isInteger(capacity)||capacity<1) return notifyFormError("Vérifiez le nom et la capacité de la table.");
    const query=editingTable
      ? supabase.from("restaurant_tables").update({table_name:name,capacity}).eq("id",editingTable.id).eq("maquis_id",maquis.id)
      : supabase.from("restaurant_tables").insert({maquis_id:maquis.id,table_name:name,capacity,status:"available"});
    const {error}=await query;
    if(error) return notifyError(error);
    setModal("");setEditingTable(null);setTableForm({table_name:"",capacity:"4"});
    notify(editingTable?"Table modifiée.":"Table ajoutée.");await loadData();
  }
  function openTable(table=null) {
    setEditingTable(table);
    setTableForm(table?{table_name:table.table_name,capacity:String(table.capacity)}:{table_name:"",capacity:"4"});
    setModal("table");
  }
  async function updateTableStatus(table,status) {
    if(status==="available" && table.status!=="available") {
      const {data,error}=await supabase.from("orders").select("id")
        .eq("maquis_id",maquis.id).eq("table_id",table.id)
        .in("status",["pending","preparing","ready","served"]).limit(1);
      if(error) return notify("Impossible de vérifier les commandes liées à cette table. Réessayez.");
      if(data?.length) return notify("Cette table possède encore une commande en cours. Terminez ou annulez cette commande avant de la libérer.");
      if(!window.confirm(`Confirmer la libération de la table « ${table.table_name} » ?`)) return;
    }
    const {error}=await supabase.from("restaurant_tables").update({status}).eq("id",table.id).eq("maquis_id",maquis.id);
    if(error) notifyError(error); else {notify(status==="available"?"Table libérée.":"État de la table mis à jour.");await loadData();}
  }
  async function saveStockMovement(e) {
    e.preventDefault();
    const quantity=Number(stockForm.quantity);
    const selectedProduct=products.find(p=>p.id===stockForm.product_id);
    const unitCost=Number(stockForm.unit_cost===""?(selectedProduct?.cost_price??0):stockForm.unit_cost);
    if (!stockForm.product_id || !Number.isFinite(quantity) || quantity<0 || (stockForm.movement_type!=="adjustment"&&quantity<=0) || (!isFractionalUnit(selectedProduct?.unit)&&!Number.isInteger(quantity))) {
      return notifyFormError("Sélectionnez un produit et indiquez une quantité valide, conforme à son unité.");
    }
    if(!Number.isFinite(unitCost)||unitCost<0||!Number.isInteger(unitCost)) return notify("Le coût unitaire doit être un montant positif ou nul en FCFA, sans décimales.");
    try {
      const {error}=await supabase.rpc("record_stock_movement",{
        p_maquis_id:maquis.id,
        p_product_id:stockForm.product_id,
        p_movement_type:stockForm.movement_type,
        p_quantity:quantity,
        p_unit_cost:unitCost,
        p_reason:stockForm.reason.trim()||null
      });
      if(error) throw error;
      setModal("");
      setStockForm({product_id:"",movement_type:"in",quantity:"",unit_cost:"",reason:""});
      await loadData();
      notify("Mouvement de stock enregistré. Le stock a été actualisé.");
    } catch(error) { notifyError(error, "Impossible d'enregistrer le mouvement."); }
  }

  async function savePayment(e) {
    e.preventDefault();
    try {
      const order=orders.find(o=>o.id===paymentForm.order_id);
      const amount=Number(paymentForm.amount);
      if(!order||paymentForm.amount===""||!Number.isFinite(amount)||amount<=0||!Number.isInteger(amount)) return notifyFormError("Le montant reçu doit être positif en FCFA, sans décimales.");
      const {data:orderPayments,error:paymentsError}=await supabase.from("payments").select("amount").eq("maquis_id",maquis.id).eq("order_id",order.id);
      if(paymentsError) return notifyError(paymentsError, "Impossible de vérifier les paiements déjà reçus. Réessayez.");
      const already=(orderPayments||[]).reduce((sum,p)=>sum+Number(p.amount),0);
      const remaining=Number(order.total)-already;
      if(amount>remaining) return notify("Le montant dépasse le reste à payer ("+money(Math.max(0,remaining))+").");
      const {error}=await supabase.from("payments").insert({maquis_id:maquis.id,order_id:order.id,amount,payment_method:paymentForm.payment_method,reference:paymentForm.reference.trim()||null,received_by:session.user.id});
      if(error) return notifyError(error, "Impossible d'enregistrer le paiement.");
      let statusWarning = "";
      if(amount>=remaining) {
        const result=await supabase.from("orders").update({status:"paid"}).eq("id",order.id).eq("maquis_id",maquis.id);
        if(result.error) statusWarning = "Paiement enregistré, mais le statut de la commande n'a pas pu être actualisé. Actualisez les données ou réessayez.";
      }
      setModal("");setPaymentForm({order_id:"",amount:"",payment_method:"cash",reference:""});
      await loadData();
      notify(statusWarning || "Paiement enregistré.");
    } catch(error) {
      notifyError(error, "Le paiement n'a pas pu être enregistré. Vérifiez votre connexion puis réessayez.");
    }
  }
  if (authLoading) return <div className="splash"><div className="splash-logo"><Utensils/></div><b>TBVJMT GESTION</b><span>Chargement de votre espace…</span></div>;
  if (!session) return <AuthScreen/>;
  if (isSuperAdmin) return <SuperAdminPanel maquisList={adminMaquis} platformSettings={platformSettings} onUpdate={updateAdminMaquis} onSaveSettings={updatePlatformSettings} onSignOut={signOut} />;
  if (!maquis) return <div className="splash"><div className="loader"/><b>Préparation de votre espace</b><span>{loading?"Chargement des données…":"Vérification du compte…"}</span><button className="btn outline" onClick={signOut}>Se déconnecter</button></div>;

  const title = page==="settings" ? "Paramètres" : (nav.find(n=>n.id===page)?.label || "Vue d'ensemble");
  const subscriptionExpired = maquis.manual_suspended || (maquis.subscription_status==="trial" && new Date(maquis.trial_ends_at)<new Date()) || (maquis.subscription_status==="active" && maquis.paid_until && new Date(maquis.paid_until)<new Date());
  const subscriptionReminder = getSubscriptionReminder(maquis, platformSettings.subscription_warning_days);

  return <div className="app-shell">
    <PwaInstallPrompt/>
    <aside className={`sidebar ${sidebarOpen?"open":""}`}>
      <div className="side-brand"><span className="brand-icon"><BottleLogo size={19}/></span><span>TBVJMT <b>GESTION</b></span><button className="mobile-close" onClick={()=>setSidebarOpen(false)}><X/></button></div>
      <div className="business-switch"><div className="business-avatar">{maquis.business_name?.slice(0,1)?.toUpperCase()||"M"}</div><div><b>{maquis.business_name}</b><small>{staff?`Employé • ${staff.role}`:"Espace propriétaire"}</small></div><ChevronDown size={15}/></div>
      <div className="nav-caption">MENU PRINCIPAL</div>
      <nav className="main-nav">{allowedNav.map(n=><button key={n.id} className={page===n.id?"active":""} onClick={()=>{setPage(n.id);setSidebarOpen(false);setSearch("");}}><n.icon size={18}/><span>{n.label}</span>{n.id==="products"&&<small>{products.length}</small>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><Coffee size={18}/></div><b>Un outil pour votre maquis</b><p>Gardez un œil sur votre activité, chaque jour.</p></div>{!staff&&<button className={`nav-link ${page==="settings"?"settings-active":""}`} onClick={()=>{setPage("settings");setSidebarOpen(false);setSearch("");}}><Settings size={17}/> Paramètres</button>}<button className="profile-row" onClick={signOut}><div className="profile-avatar">{session.user.email?.slice(0,1).toUpperCase()}</div><div><b>{staff?.full_name||maquis.owner_name||"Mon compte"}</b><small>{session.user.email}</small></div><LogOut size={17}/></button></div>
    </aside>
    {sidebarOpen&&<div className="scrim" onClick={()=>setSidebarOpen(false)}/>}
    <main className="main-area">
      <header className="topbar"><div className="top-left"><button className="menu-btn" onClick={()=>setSidebarOpen(true)}><Menu/></button><div><div className="breadcrumb">TBVJMT GESTION <span>/</span> {title}</div><h1>{title}</h1></div></div><div className="top-actions"><div className="today-pill"><Clock3 size={15}/>{new Intl.DateTimeFormat("fr-FR",{weekday:"short",day:"numeric",month:"short"}).format(new Date())}</div><button className="icon-btn" onClick={()=>notify(lowStock.length?`${lowStock.length} produit(s) en stock bas.`:"Aucune alerte de stock.")}><Bell size={18}/>{lowStock.length>0&&<i/>}</button><div className="top-avatar">{(maquis.owner_name||maquis.business_name||"M").slice(0,1).toUpperCase()}</div></div></header>
      {subscriptionExpired&&<div className="alert warning subscription-alert">Votre accès est suspendu ou votre période d'essai est terminée. Contactez l'administrateur de TBVJMT GESTION.</div>}
      {subscriptionReminder&&<div className="alert warning subscription-alert subscription-reminder" role="status">
        <b>Attention : échéance proche.</b> {subscriptionReminder.isTrial?"Votre période d'essai":"Votre abonnement"} {subscriptionReminder.remainingDays===0?"se termine aujourd'hui":"se termine dans "+subscriptionReminder.remainingDays+" jour(s)"} (le {dateLabel(subscriptionReminder.endValue)}). Prévenez le propriétaire pour organiser le renouvellement et éviter l'interruption de l'accès.
      </div>}
      <div className="content">
        {page==="overview"&&<Overview maquis={maquis} products={products} orders={orders} expenses={expenses} tables={tables} todayTotal={todayTotal} todayOrders={todayOrders} lowStock={lowStock} setPage={setPage} />}
        {page==="settings"&&!staff&&<div className="settings-layout">
          <section className="section-card settings-section">
            <div className="section-head"><div><h2>Informations du maquis</h2><p>Ces informations identifient votre établissement dans le logiciel.</p></div><span className="soft-badge">Établissement</span></div>
            <form className="settings-form" onSubmit={saveSettings}>
              <Field label="Nom du maquis" value={settingsForm.business_name} onChange={v=>setSettingsForm(p=>({...p,business_name:v}))} placeholder="Nom de votre établissement" required/>
              <Field label="Nom du propriétaire" value={settingsForm.owner_name} onChange={v=>setSettingsForm(p=>({...p,owner_name:v}))} placeholder="Nom du responsable" required/>
              <Field label="Téléphone" value={settingsForm.phone} onChange={v=>setSettingsForm(p=>({...p,phone:v}))} placeholder="Numéro de téléphone"/>
              <Field label="Adresse" value={settingsForm.address} onChange={v=>setSettingsForm(p=>({...p,address:v}))} placeholder="Commune, quartier"/>
              <div className="settings-actions"><button className="btn primary" disabled={settingsSaving}>{settingsSaving?"Enregistrement…":"Enregistrer les informations"}</button></div>
            </form>
          </section>
          <section className="section-card settings-section">
            <div className="section-head"><div><h2>Sécurité du compte</h2><p>Modifiez le mot de passe utilisé pour vous connecter.</p></div><span className="soft-badge">Compte</span></div>
            <form className="settings-form" onSubmit={changePassword}>
              <Field label="Nouveau mot de passe" type="password" value={passwordForm.password} onChange={v=>setPasswordForm(p=>({...p,password:v}))} placeholder="8 caractères minimum" minLength={8} autoComplete="new-password" required/>
              <Field label="Confirmer le nouveau mot de passe" type="password" value={passwordForm.confirmation} onChange={v=>setPasswordForm(p=>({...p,confirmation:v}))} placeholder="Répétez le mot de passe" minLength={8} autoComplete="new-password" required/>
              <div className="settings-actions"><button className="btn primary" disabled={passwordSaving}>{passwordSaving?"Modification…":"Modifier le mot de passe"}</button></div>
            </form>
          </section>
          <section className="section-card settings-section">
            <div className="section-head"><div><h2>Votre compte et votre accès</h2><p>Informations de consultation, sans modification de votre abonnement.</p></div><span className="soft-badge">Informations</span></div>
            <div className="settings-info-list">
              <div><span>Adresse e-mail de connexion</span><b>{session.user.email||"Non renseignée"}</b></div>
              <div><span>Type de compte</span><b>Propriétaire du maquis</b></div>
              <div><span>Statut de l'accès</span><b>{maquis.manual_suspended?"Suspendu":maquis.subscription_status==="trial"?"Période d'essai":maquis.subscription_status==="active"?"Abonnement actif":maquis.subscription_status||"Non renseigné"}</b></div>
              {maquis.subscription_status==="trial"&&maquis.trial_ends_at&&<div><span>Fin de la période d'essai</span><b>{dateLabel(maquis.trial_ends_at)}</b></div>}
              {maquis.subscription_status==="active"&&maquis.paid_until&&<div><span>Accès payé jusqu'au</span><b>{dateLabel(maquis.paid_until)}</b></div>}
            </div>
          </section>
          <section className="section-card settings-section">
            <div className="section-head"><div><h2>Gestion de l'équipe</h2><p>Les invitations, rôles et accès des employés sont gérés dans la rubrique Équipe.</p></div><Users size={20}/></div>
            <button type="button" className="btn outline" onClick={()=>setPage("staff")}>Ouvrir la gestion de l'équipe <ArrowUpRight size={16}/></button>
          </section>
          <section className="section-card settings-section settings-about">
            <div className="section-head"><div><h2>À propos de TBVJMT GESTION</h2><p>Application web installable pour la gestion de votre maquis.</p></div><Settings size={20}/></div>
            <div className="settings-info-list"><div><span>Application</span><b>TBVJMT GESTION</b></div><div><span>Mode d'utilisation</span><b>Application web installable (PWA)</b></div></div>
          </section>
        </div>}
        {page==="products"&&<section className="section-card"><div className="section-head"><div><h2>Catalogue des produits</h2><p>Gérez les articles et les prix de vente de votre maquis.</p></div><button className="btn primary" onClick={()=>openProduct()}><Plus size={17}/> Ajouter un produit</button></div><div className="toolbar"><div className="searchbox"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Rechercher un produit…"/></div><span className="result-count">{filteredProducts.length} produit(s)</span></div><ProductTable products={filteredProducts} categories={categories} onEdit={openProduct} onToggleActive={setProductActive}/></section>}
        {page==="categories"&&<section className="section-card"><div className="section-head"><div><h2>Catégories</h2><p>Classez vos produits pour les retrouver facilement.</p></div><button className="btn primary" onClick={()=>setModal("category")}><Plus size={17}/> Ajouter une catégorie</button></div>{categories.length===0?<Empty icon={Tag} title="Aucune catégorie" text="Créez votre première catégorie pour organiser vos produits."/>:<div className="category-grid">{categories.map(c=><div className="category-tile" key={c.id}><div className="category-symbol"><Tag/></div><div><b>{c.name}</b><small>{products.filter(p=>p.category_id===c.id).length} produit(s)</small></div><button className="icon-btn danger" onClick={()=>deleteCategory(c)}><Trash2 size={16}/></button></div>)}</div>}</section>}
        {page==="tables"&&<section className="section-card"><div className="section-head"><div><h2>Tables du maquis</h2><p>Gérez les places, les états et la libération des tables.</p></div><button className="btn primary" onClick={()=>openTable()}><Plus size={17}/> Ajouter une table</button></div>{tables.length===0?<Empty icon={Table2} title="Aucune table" text="Ajoutez les tables de votre salle pour les associer aux commandes."/>:<div className="category-grid">{tables.map(t=><div className="category-tile" key={t.id}><div className="category-symbol"><Table2/></div><div><b>{t.table_name}</b><small>{t.capacity} places · {({available:"Disponible",occupied:"Occupée",reserved:"Réservée",inactive:"Inactive"}[t.status]||t.status)}</small></div><div className="table-actions"><select aria-label={`État de ${t.table_name}`} value={t.status} onChange={e=>updateTableStatus(t,e.target.value)}><option value="available">Disponible</option><option value="occupied">Occupée</option><option value="reserved">Réservée</option><option value="inactive">Inactive</option></select><button type="button" className="icon-btn" aria-label={`Modifier ${t.table_name}`} title="Modifier la table" onClick={()=>openTable(t)}><Edit3 size={16}/></button>{t.status==="occupied"&&<button type="button" className="btn outline" onClick={()=>updateTableStatus(t,"available")}>Libérer la table</button>}</div></div>)}</div>}</section>}
        {page==="beverages"&&<BeverageManagement maquis={maquis} products={products} staff={staff} onRefresh={loadData} onNotify={notify}/>}
        {page==="orders"&&<OrdersPanel promotions={promotions} packagings={packagings} orders={orders} ordersHasMore={ordersHasMore} ordersLoadingMore={ordersLoadingMore} onLoadMore={loadMoreOrders} products={products.filter(p=>p.active)} tables={tables} onCreate={createOrder}/> }
        {page==="payments"&&<section className="section-card"><div className="section-head"><div><h2>Paiements reçus</h2><p>Enregistrez les règlements et consultez l'historique.</p></div><button className="btn primary" onClick={()=>setModal("payment")}><Plus size={17}/> Enregistrer un paiement</button></div>{payments.length===0?<Empty icon={CreditCard} title="Aucun paiement" text="Les paiements enregistrés apparaîtront ici."/>:<div className="simple-list">{payments.map(p=>{const order=orders.find(o=>o.id===p.order_id);return <div className="simple-row" key={p.id}><div className="recent-icon"><CreditCard size={17}/></div><div className="recent-info"><b>Commande #{order?.order_number||String(p.order_id).slice(0,8)}</b><small>{({cash:"Espèces",mobile_money:"Mobile Money",card:"Carte bancaire",bank_transfer:"Virement",other:"Autre"}[p.payment_method]||p.payment_method)} · {dateLabel(p.paid_at)}</small></div><div className="recent-right"><b>{money(p.amount)}</b><small>{p.reference||"Sans référence"}</small></div></div>})}</div>}{paymentsHasMore&&<div className="load-more-wrap" style={{display:"flex",justifyContent:"center",marginTop:16}}><button className="btn outline" onClick={loadMorePayments} disabled={paymentsLoadingMore}>{paymentsLoadingMore?"Chargement…":"Afficher plus"}</button></div>}</section>}
        {page==="stock"&&<div className="staff-layout">
          <section className="section-card"><div className="section-head"><div><h2>État du stock</h2><p>Surveillez les quantités disponibles et les seuils d'alerte.</p></div><div className="stock-head-actions"><span className="soft-badge">{lowStock.length} alerte(s)</span><button className="btn primary" onClick={()=>{setStockForm({product_id:"",movement_type:"in",quantity:"",unit_cost:"",reason:""});setModal("stock");}}><Plus size={17}/> Mouvement de stock</button></div></div><ProductTable products={products.filter(p=>p.track_stock)} categories={categories} stockOnly/></section>
          <section className="section-card"><div className="section-head"><div><h2>Historique des mouvements</h2><p>Consultez toutes les entrées, sorties, ventes et corrections de stock.</p></div><span className="result-count">{stockMovements.length} mouvement(s)</span></div>
            {!stockMovements.length?<Empty icon={Boxes} title="Aucun mouvement enregistré" text="Les entrées, sorties manuelles et ventes apparaîtront ici."/>:<div className="simple-list">{stockMovements.map(movement=>{const product=products.find(p=>p.id===movement.product_id);const labels={in:"Entrée",out:"Sortie",adjustment:"Ajustement",sale:"Vente"};return <div className="simple-row" key={movement.id}><div className="recent-icon"><Boxes size={17}/></div><div className="recent-info"><b>{product?.name||"Produit"}</b><small>{labels[movement.movement_type]||movement.movement_type} · {dateLabel(movement.created_at)}{movement.reason?" · "+movement.reason:""}</small></div><div className="recent-right"><b>{movement.movement_type==="in"?"+":movement.movement_type==="out"||movement.movement_type==="sale"?"−":""}{money(movement.quantity).replace(" F","")} {product?.unit||""}</b><small>{money(Number(movement.unit_cost)*Number(movement.quantity))}</small></div></div>})}</div>}{stockMovementsHasMore&&<div className="load-more-wrap" style={{display:"flex",justifyContent:"center",marginTop:16}}><button className="btn outline" onClick={loadMoreStockMovements} disabled={stockMovementsLoadingMore}>{stockMovementsLoadingMore?"Chargement…":"Afficher plus"}</button></div>}
          </section>
        </div>}
        {page==="expenses"&&<section className="section-card"><div className="section-head"><div><h2>Dépenses</h2><p>Enregistrez les sorties d'argent de votre maquis. Les opérations restent conservées dans l'historique.</p></div><button className="btn primary" onClick={()=>setModal("expense")}><Plus size={17}/> Ajouter une dépense</button></div>{expenses.length===0?<Empty icon={CircleDollarSign} title="Aucune dépense" text="Ajoutez vos achats et autres dépenses pour suivre vos sorties."/>:<div className="simple-list">{expenses.map(x=><div className="simple-row" key={x.id}><div className="recent-icon"><CircleDollarSign size={17}/></div><div className="recent-info"><b>{x.title}</b><small>{x.category} · {dateLabel(x.expense_date)}</small></div><div className="recent-right"><b>{money(x.amount)}</b></div></div>)}</div>}{expensesHasMore&&<div className="load-more-wrap" style={{display:"flex",justifyContent:"center",marginTop:16}}><button className="btn outline" onClick={loadMoreExpenses} disabled={expensesLoadingMore}>{expensesLoadingMore?"Chargement…":"Afficher plus"}</button></div>}</section>}
        {page==="staff"&&<div className="staff-layout">
          <section className="section-card">
            <div className="section-head"><div><h2>Votre équipe</h2><p>Gérez les accès et les responsabilités de vos employés.</p></div><button className="btn primary" onClick={()=>{setInviteLink("");setModal("staff_invite");}}><Plus size={17}/> Inviter un employé</button></div>
            {!staffMembers.length?<Empty icon={Users} title="Aucun employé pour le moment" text="Envoyez une invitation pour donner un accès individuel à votre équipe."/>:<div className="simple-list">{staffMembers.map(person=><div className="simple-row" key={person.id}><div className="recent-icon"><Users size={17}/></div><div className="recent-info"><b>{person.full_name}</b><small>{{manager:"Gérant",server:"Serveur",cashier:"Caissier",stock_manager:"Responsable du stock"}[person.role]||person.role} · Depuis le {dateLabel(person.created_at)}</small></div><div className="recent-right"><select className="staff-role-select" aria-label={"Rôle de "+person.full_name} value={person.role} onChange={e=>changeStaffRole(person,e.target.value)}><option value="manager">Gérant</option><option value="server">Serveur</option><option value="cashier">Caissier</option><option value="stock_manager">Responsable du stock</option></select><span className={"active-pill "+(person.active?"on":"off")}>{person.active?"Actif":"Désactivé"}</span><button className="btn outline staff-toggle" onClick={()=>toggleStaffMember(person)}>{person.active?"Désactiver":"Réactiver"}</button></div></div>)}</div>}
          </section>
          <section className="section-card">
            <div className="section-head"><div><h2>Invitations</h2><p>Les liens en attente expirent après 7 jours.</p></div><span className="soft-badge">{staffInvitations.filter(i=>i.status==="pending"&&new Date(i.expires_at)>new Date()).length} en attente</span></div>
            {!staffInvitations.length?<Empty icon={Mail} title="Aucune invitation" text="Les invitations envoyées apparaîtront ici."/>:<div className="simple-list">{staffInvitations.map(inv=><div className="simple-row" key={inv.id}><div className="recent-icon"><Mail size={17}/></div><div className="recent-info"><b>{inv.full_name}</b><small>{inv.email} · {{manager:"Gérant",server:"Serveur",cashier:"Caissier",stock_manager:"Responsable du stock"}[inv.role]||inv.role}</small></div><div className="recent-right"><span className={"active-pill "+(inv.status==="pending"&&new Date(inv.expires_at)>new Date()?"on":"off")}>{inv.status==="pending"&&new Date(inv.expires_at)<=new Date()?"Expirée":({pending:"En attente",accepted:"Acceptée",expired:"Expirée",revoked:"Annulée"}[inv.status]||inv.status)}</span>{inv.status==="pending"&&new Date(inv.expires_at)>new Date()&&<button className="btn outline staff-toggle" onClick={()=>revokeStaffInvitation(inv)}>Annuler</button>}</div></div>)}</div>}
          </section>
        </div>}
        {page==="reports"&&<ReportsPanel data={reportData} loading={reportLoading} period={reportPeriod} onPeriodChange={setReportPeriod} />}
      </div>
      <footer className="footer"><span>© {new Date().getFullYear()} TBVJMT GESTION</span><span>La gestion de votre maquis, simplement.</span></footer>
    </main>
    {modal==="product"&&<Modal error={modalError} title={editing?"Modifier le produit":"Ajouter un produit"} onClose={()=>setModal("")}><form className="modal-form" onSubmit={saveProduct}><Field label="Nom du produit" value={productForm.name} onChange={v=>setProductForm(p=>({...p,name:v}))} placeholder="Ex. Poulet braisé" required/><div className="form-row"><label className="field"><span>Catégorie</span><select value={productForm.category_id} onChange={e=>setProductForm(p=>({...p,category_id:e.target.value}))}><option value="">Sans catégorie</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><Field label="Référence / code" value={productForm.sku} onChange={v=>setProductForm(p=>({...p,sku:v}))} placeholder="Optionnel"/></div><div className="form-row"><Field label="Prix de vente (FCFA)" type="number" min="1" step="1" inputMode="numeric" hint="Montant entier en FCFA, supérieur à zéro." value={productForm.sale_price} onChange={v=>setProductForm(p=>({...p,sale_price:v}))} required/><Field label="Prix d'achat (FCFA)" type="number" min="0" step="1" value={productForm.cost_price} onChange={v=>setProductForm(p=>({...p,cost_price:v}))}/></div><div className="form-row"><Field label="Quantité en stock" type="number" min="0" step={isFractionalUnit(productForm.unit)?"0.01":"1"} value={productForm.stock_quantity} onChange={v=>setProductForm(p=>({...p,stock_quantity:v}))}/><Field label="Alerte stock à partir de" type="number" min="0" step={isFractionalUnit(productForm.unit)?"0.01":"1"} value={productForm.low_stock_threshold} onChange={v=>setProductForm(p=>({...p,low_stock_threshold:v}))}/></div><label className="field"><span>Unité</span><select value={productForm.unit} onChange={e=>setProductForm(p=>({...p,unit:e.target.value}))}>{!["unité","pièce","bouteille","portion","plat","casier","sachet","carton","kg","g","litre","ml","cl","mètre"].includes(productForm.unit)&&<option value={productForm.unit}>{productForm.unit}</option>}<option value="unité">Unité</option><option value="pièce">Pièce</option><option value="bouteille">Bouteille</option><option value="portion">Portion</option><option value="plat">Plat</option><option value="casier">Casier</option><option value="sachet">Sachet</option><option value="carton">Carton</option><option value="kg">Kilogramme (kg)</option><option value="g">Gramme (g)</option><option value="litre">Litre</option><option value="ml">Millilitre (ml)</option><option value="cl">Centilitre (cl)</option><option value="mètre">Mètre</option></select></label><label className="checkline"><input type="checkbox" checked={productForm.track_stock} onChange={e=>setProductForm(p=>({...p,track_stock:e.target.checked}))}/> Suivre le stock de ce produit</label><div className="modal-actions"><button type="button" className="btn outline" onClick={()=>setModal("")}>Annuler</button><button className="btn primary"><Check size={16}/> Enregistrer</button></div></form></Modal>}
    {modal==="category"&&<Modal error={modalError} title="Nouvelle catégorie" onClose={()=>setModal("")}><form className="modal-form" onSubmit={addCategory}><Field label="Nom de la catégorie" value={categoryName} onChange={setCategoryName} placeholder="Ex. Boissons" required/><div className="modal-actions"><button type="button" className="btn outline" onClick={()=>setModal("")}>Annuler</button><button className="btn primary"><Plus size={16}/> Ajouter</button></div></form></Modal>}
    {modal==="expense"&&<Modal error={modalError} title="Nouvelle dépense" onClose={()=>setModal("")}><form className="modal-form" onSubmit={saveExpense}><Field label="Libellé" value={expenseForm.title} onChange={v=>setExpenseForm(p=>({...p,title:v}))} placeholder="Ex. Achat de charbon" required/><div className="form-row"><label className="field"><span>Catégorie</span><select value={expenseForm.category} onChange={e=>setExpenseForm(p=>({...p,category:e.target.value}))}>{["Approvisionnement","Salaires","Transport","Électricité / Eau","Entretien","Loyer","Autre"].map(v=><option key={v}>{v}</option>)}</select></label><Field label="Montant (FCFA)" type="number" min="1" step="1" inputMode="numeric" hint="Montant entier en FCFA, supérieur à zéro." value={expenseForm.amount} onChange={v=>setExpenseForm(p=>({...p,amount:v}))} required/></div><Field label="Date" type="date" value={expenseForm.expense_date} onChange={v=>setExpenseForm(p=>({...p,expense_date:v}))} required/><Field label="Description (facultatif)" value={expenseForm.description} onChange={v=>setExpenseForm(p=>({...p,description:v}))}/><div className="modal-actions"><button type="button" className="btn outline" onClick={()=>setModal("")}>Annuler</button><button className="btn primary"><Check size={16}/> Enregistrer</button></div></form></Modal>}
    {modal==="table"&&<Modal error={modalError} title={editingTable?"Modifier une table":"Ajouter une table"} onClose={()=>{setModal("");setEditingTable(null);}}><form className="modal-form" onSubmit={saveTable}><Field label="Nom de la table" value={tableForm.table_name} onChange={v=>setTableForm(p=>({...p,table_name:v}))} placeholder="Ex. Table 1" required/><Field label="Nombre de places" type="number" min="1" step="1" value={tableForm.capacity} onChange={v=>setTableForm(p=>({...p,capacity:v}))} required/><div className="modal-actions"><button type="button" className="btn outline" onClick={()=>{setModal("");setEditingTable(null);}}>Annuler</button><button className="btn primary">{editingTable?<><Check size={16}/> Enregistrer</>:<><Plus size={16}/> Ajouter</>}</button></div></form></Modal>}
    {modal==="stock"&&<Modal error={modalError} title="Enregistrer un mouvement de stock" onClose={()=>setModal("")}>
      <form className="modal-form" onSubmit={saveStockMovement}>
        <label className="field"><span>Produit</span><select value={stockForm.product_id} onChange={e=>{const id=e.target.value;const product=products.find(p=>p.id===id);setStockForm(p=>({...p,product_id:id,unit_cost:String(product?.cost_price||0)}));}} required><option value="">Choisir un produit</option>{products.filter(p=>p.track_stock&&p.active).map(p=><option key={p.id} value={p.id}>{p.name} · Stock : {p.stock_quantity} {p.unit}</option>)}</select></label>
        <label className="field"><span>Type de mouvement</span><select value={stockForm.movement_type} onChange={e=>setStockForm(p=>({...p,movement_type:e.target.value,quantity:""}))}><option value="in">Entrée — approvisionnement</option><option value="out">Sortie — perte ou consommation</option><option value="adjustment">Ajustement — inventaire réel</option></select></label>
        <Field label={stockForm.movement_type==="adjustment"?"Quantité réellement comptée":"Quantité"} type="number" value={stockForm.quantity} onChange={v=>setStockForm(p=>({...p,quantity:v}))} placeholder="0" required/>
        {stockForm.movement_type!=="out"&&<Field label="Coût unitaire (FCFA)" type="number" value={stockForm.unit_cost} onChange={v=>setStockForm(p=>({...p,unit_cost:v}))}/>}
        <Field label="Motif (facultatif)" value={stockForm.reason} onChange={v=>setStockForm(p=>({...p,reason:v}))} placeholder="Ex. Réapprovisionnement fournisseur"/>
        {stockForm.movement_type==="adjustment"&&<p className="form-hint">L'ajustement remplace la quantité actuelle par le stock réellement compté. L'historique conserve l'écart constaté.</p>}
        <div className="modal-actions"><button type="button" className="btn outline" onClick={()=>setModal("")}>Annuler</button><button className="btn primary"><Check size={16}/> Enregistrer</button></div>
      </form>
    </Modal>}
    {modal==="staff_invite"&&<Modal error={modalError} title="Inviter un employé" onClose={()=>setModal("")}>
      <form className="modal-form" onSubmit={createStaffInvitation}>
        <Field label="Nom complet" value={inviteForm.full_name} onChange={v=>setInviteForm(p=>({...p,full_name:v}))} placeholder="Ex. Koffi Jean" required/>
        <Field label="Adresse e-mail" type="email" value={inviteForm.email} onChange={v=>setInviteForm(p=>({...p,email:v}))} placeholder="employe@exemple.com" required/>
        <label className="field"><span>Rôle dans le maquis</span><select value={inviteForm.role} onChange={e=>setInviteForm(p=>({...p,role:e.target.value}))}><option value="server">Serveur</option><option value="cashier">Caissier</option><option value="stock_manager">Responsable du stock</option><option value="manager">Gérant</option></select></label>
        <p className="form-hint">L'employé devra créer son compte avec cette adresse e-mail et la vérifier pour activer son accès.</p>
        <div className="modal-actions"><button type="button" className="btn outline" onClick={()=>setModal("")}>Fermer</button><button className="btn primary"><Mail size={16}/> Créer l'invitation</button></div>
        {inviteLink&&<div className="invite-result"><b>Invitation prête à partager</b><p>Envoyez ce lien à l'employé par WhatsApp ou par e-mail. Il est valable 7 jours et ne peut être utilisé qu'une fois.</p><textarea readOnly value={inviteLink} onFocus={e=>e.target.select()}/><button type="button" className="btn outline full" onClick={copyInviteLink}>Copier le lien d'invitation</button></div>}
      </form>
    </Modal>}
    {modal==="payment"&&<Modal error={modalError} title="Enregistrer un paiement" onClose={()=>setModal("")}><form className="modal-form" onSubmit={savePayment}><label className="field"><span>Commande à régler</span><select value={paymentForm.order_id} onChange={e=>{const id=e.target.value;const order=orders.find(o=>o.id===id);const paid=payments.filter(p=>p.order_id===id).reduce((a,p)=>a+Number(p.amount),0);setPaymentForm(p=>({...p,order_id:id,amount:order?String(Math.max(0,Number(order.total)-paid)):""}));}} required><option value="">Choisir une commande</option>{orders.filter(o=>o.status!=="cancelled").map(o=>{const paid=payments.filter(p=>p.order_id===o.id).reduce((a,p)=>a+Number(p.amount),0);const due=Math.max(0,Number(o.total)-paid);return due>0?<option key={o.id} value={o.id}>Commande #{o.order_number} · Reste {money(due)}</option>:null;})}</select></label><Field label="Montant reçu (FCFA)" type="number" min="1" step="1" inputMode="numeric" hint="Le montant ne peut pas dépasser le reste à payer." value={paymentForm.amount} onChange={v=>setPaymentForm(p=>({...p,amount:v}))} required/><label className="field"><span>Mode de paiement</span><select value={paymentForm.payment_method} onChange={e=>setPaymentForm(p=>({...p,payment_method:e.target.value}))}><option value="cash">Espèces</option><option value="mobile_money">Mobile Money</option><option value="card">Carte bancaire</option><option value="bank_transfer">Virement</option><option value="other">Autre</option></select></label><Field label="Référence (facultatif)" value={paymentForm.reference} onChange={v=>setPaymentForm(p=>({...p,reference:v}))}/><div className="modal-actions"><button type="button" className="btn outline" onClick={()=>setModal("")}>Annuler</button><button className="btn primary"><Check size={16}/> Enregistrer</button></div></form></Modal>}
    {toast&&<div className="toast"><Check size={17}/>{toast}<button onClick={()=>setToast("")}><X size={15}/></button></div>}
  </div>;
}


function SuperAdminPanel({maquisList,platformSettings,onUpdate,onSaveSettings,onSignOut}) {
  const [search,setSearch] = useState("");
  const [filter,setFilter] = useState("all");
  const [busyId,setBusyId] = useState("");
  const [warningDays,setWarningDays] = useState(String(platformSettings.subscription_warning_days ?? 7));
  const [savingSettings,setSavingSettings] = useState(false);
  useEffect(()=>setWarningDays(String(platformSettings.subscription_warning_days ?? 7)),[platformSettings.subscription_warning_days]);
  const filtered = maquisList.filter(item => {
    const term = search.trim().toLowerCase();
    const matchesText = !term || [item.business_name,item.owner_name,item.phone,item.address].some(value => String(value||"").toLowerCase().includes(term));
    const matchesStatus = filter==="all" || (filter==="suspended" ? item.manual_suspended || item.subscription_status==="suspended" : item.subscription_status===filter);
    return matchesText && matchesStatus;
  });
  const now = Date.now();
  const isAutomaticallyExpired = item => item.subscription_status==="trial"
    ? !item.trial_ends_at || new Date(item.trial_ends_at).getTime() <= now
    : item.subscription_status==="active" && !!item.paid_until && new Date(item.paid_until).getTime() <= now;
  const active = maquisList.filter(item => item.subscription_status==="active" && !item.manual_suspended && !isAutomaticallyExpired(item)).length;
  const trials = maquisList.filter(item => item.subscription_status==="trial" && !item.manual_suspended && !isAutomaticallyExpired(item)).length;
  const suspended = maquisList.filter(item => item.manual_suspended || item.subscription_status==="suspended" || isAutomaticallyExpired(item)).length;
  const statusLabel = item => item.manual_suspended ? "Désactivé manuellement"
    : item.subscription_status==="suspended" ? "Suspendu"
    : isAutomaticallyExpired(item) ? (item.subscription_status==="trial" ? "Essai expiré" : "Abonnement expiré")
    : item.subscription_status==="trial" ? "Période d’essai" : "Actif";
  const dateInput = value => value ? new Date(value).toISOString().slice(0,10) : "";
  async function toggle(item) {
    const changes = item.manual_suspended
      ? {manual_suspended:false}
      : item.subscription_status==="suspended"
        ? {subscription_status:item.trial_ends_at && new Date(item.trial_ends_at).getTime()>now ? "trial" : "active",manual_suspended:false}
        : {manual_suspended:true};
    setBusyId(item.id);
    await onUpdate(item.id, changes);
    setBusyId("");
  }
  async function updateEndDate(item,value) {
    setBusyId(item.id);
    const field=item.subscription_status==="trial"?"trial_ends_at":"paid_until";
    await onUpdate(item.id, {[field]:value ? new Date(value+"T23:59:59").toISOString() : null});
    setBusyId("");
  }
  async function saveSettings(e) {
    e.preventDefault();
    const value=Number(warningDays);
    if(!Number.isInteger(value)||value<1||value>365) return;
    setSavingSettings(true);
    await onSaveSettings(value);
    setSavingSettings(false);
  }
  return <div className="admin-shell">
    <header className="admin-topbar">
      <div className="brand-mark"><span className="brand-icon"><BottleLogo size={20}/></span><span>TBVJMT <b>GESTION</b></span></div>
      <div className="admin-user"><span className="admin-chip">SUPER ADMIN</span><button className="btn outline" onClick={onSignOut}><LogOut size={16}/> Déconnexion</button></div>
    </header>
    <main className="admin-content">
      <div className="welcome-row admin-welcome"><div><span className="eyebrow">ADMINISTRATION DE LA PLATEFORME</span><h2>Supervision des maquis</h2><p>Consultez les espaces inscrits et gérez leur accès et leur abonnement.</p></div></div>
      <div className="stats-grid admin-stats">
        <div className="stat-card"><div className="stat-icon orange"><Utensils size={18}/></div><span className="stat-label">Maquis inscrits</span><strong>{maquisList.length}</strong><small>Total des espaces créés</small></div>
        <div className="stat-card"><div className="stat-icon green"><Check size={18}/></div><span className="stat-label">Abonnements actifs</span><strong>{active}</strong><small>Accès actif sans suspension</small></div>
        <div className="stat-card"><div className="stat-icon blue"><Clock3 size={18}/></div><span className="stat-label">Périodes d’essai</span><strong>{trials}</strong><small>Essais encore valides</small></div>
        <div className="stat-card"><div className="stat-icon red"><Activity size={18}/></div><span className="stat-label">Accès suspendus / expirés</span><strong>{suspended}</strong><small>À vérifier ou régulariser</small></div>
      </div>
      <section className="section-card admin-list-card admin-platform-settings">
        <div className="section-head"><div><h2>Paramètres de la plateforme</h2><p>Réglez ici les règles générales. Cette rubrique pourra accueillir d'autres réglages à l'avenir.</p></div><span className="soft-badge">Réglages généraux</span></div>
        <form className="settings-form" onSubmit={saveSettings}>
          <Field label="Prévenir avant la fin de l'abonnement (jours)" type="number" min="1" max="365" value={warningDays} onChange={setWarningDays} required hint={"Le propriétaire et les employés verront un avertissement pendant cette période. Valeur actuelle : "+platformSettings.subscription_warning_days+" jour(s)."}/>
          <div className="settings-actions"><button className="btn primary" disabled={savingSettings}>{savingSettings?"Enregistrement…":"Enregistrer les paramètres"}</button></div>
        </form>
      </section>
      <section className="section-card admin-list-card">
        <div className="section-head"><div><h2>Maquis enregistrés</h2><p>Les informations sont chargées directement depuis Supabase.</p></div><span className="soft-badge">{filtered.length} résultat(s)</span></div>
        <div className="admin-toolbar">
          <div className="searchbox"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Rechercher un maquis, propriétaire, téléphone…"/></div>
          <select className="report-period" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Tous les statuts</option><option value="trial">Période d’essai</option><option value="active">Actifs</option><option value="suspended">Suspendus / expirés</option></select>
        </div>
        {!filtered.length ? <Empty icon={Users} title="Aucun maquis trouvé" text={maquisList.length ? "Modifiez votre recherche ou le filtre de statut." : "Aucun maquis n’est encore enregistré sur la plateforme."}/> :
          <div className="admin-maquis-list">{filtered.map(item=><article className="admin-maquis-row" key={item.id}>
            <div className="admin-maquis-main"><div className="business-avatar">{item.business_name?.slice(0,1)?.toUpperCase()||"M"}</div><div><b>{item.business_name}</b><small>{item.owner_name||"Propriétaire non renseigné"} · Inscrit le {dateLabel(item.created_at)}</small><small>{item.phone||"Téléphone non renseigné"}{item.address?" · "+item.address:""}</small></div></div>
            <div className="admin-maquis-status"><span className={"active-pill "+(statusLabel(item)==="Actif"?"on":statusLabel(item)==="Période d’essai"?"on":"off")}>{statusLabel(item)}</span><small>{item.subscription_status==="trial"?"Fin d’essai : "+dateLabel(item.trial_ends_at):item.paid_until?"Payé jusqu’au : "+dateLabel(item.paid_until):"Aucune échéance de paiement"}</small></div>
            <div className="admin-maquis-actions"><label className="field"><span>{item.subscription_status==="trial"?"Fin de période d’essai":"Fin d’abonnement"}</span><input type="date" defaultValue={dateInput(item.subscription_status==="trial"?item.trial_ends_at:item.paid_until)} onChange={e=>{item._nextPaidUntil=e.target.value;}}/></label><button className="btn outline" disabled={busyId===item.id} onClick={()=>updateEndDate(item,item._nextPaidUntil ?? dateInput(item.paid_until))}>{busyId===item.id?"Enregistrement…":"Enregistrer la date"}</button><button className={"btn "+(item.manual_suspended||item.subscription_status==="suspended"?"primary":"outline")} disabled={busyId===item.id} onClick={()=>toggle(item)}>{item.manual_suspended||item.subscription_status==="suspended"?"Réactiver manuellement":"Désactiver manuellement"}</button></div>
          </article>)}</div>}
      </section>
      <footer className="footer"><span>© {new Date().getFullYear()} TBVJMT GESTION</span><span>Administration sécurisée</span></footer>
    </main>
  </div>;
}

function ReportsPanel({data,loading,period,onPeriodChange}) {
  const validOrders=data.orders.filter(order=>order.status!=="cancelled");
  const validOrderIds=new Set(validOrders.map(order=>order.id));
  const sales=validOrders.reduce((sum,order)=>sum+Number(order.total||0),0);
  const collected=data.payments.reduce((sum,payment)=>sum+Number(payment.amount||0),0);
  const expenses=data.expenses.reduce((sum,expense)=>sum+Number(expense.amount||0),0);
  const net=collected-expenses;
  const average=validOrders.length?sales/validOrders.length:0;
  const productTotals={};
  data.items.filter(item=>validOrderIds.has(item.order_id)).forEach(item=>{
    const key=item.product_name||"Produit";
    if(!productTotals[key]) productTotals[key]={quantity:0,total:0};
    productTotals[key].quantity+=Number(item.quantity||0);
    productTotals[key].total+=Number(item.line_total||0);
  });
  const bestProducts=Object.entries(productTotals).sort((a,b)=>b[1].quantity-a[1].quantity).slice(0,5);
  const dailyTotals={};
  validOrders.forEach(order=>{
    const day=String(order.created_at).slice(0,10);
    dailyTotals[day]=(dailyTotals[day]||0)+Number(order.total||0);
  });
  const daily=Object.entries(dailyTotals).sort((a,b)=>a[0].localeCompare(b[0])).slice(-10);
  const maxDaily=Math.max(1,...daily.map(item=>item[1]));
  const paymentMethods={};
  data.payments.forEach(payment=>{
    const method=({cash:"Espèces",mobile_money:"Mobile Money",card:"Carte bancaire",bank_transfer:"Virement",other:"Autre"}[payment.payment_method]||payment.payment_method);
    paymentMethods[method]=(paymentMethods[method]||0)+Number(payment.amount||0);
  });
  const periodLabel=({week:"7 derniers jours",month:"Mois en cours",year:"Année en cours"}[period]||"Période");
  return <div className="reports-layout">
    <section className="section-card">
      <div className="section-head"><div><h2>Rapport d'activité</h2><p>Analyse des ventes, encaissements et dépenses · {periodLabel}</p></div><select className="report-period" value={period} onChange={e=>onPeriodChange(e.target.value)}><option value="week">7 derniers jours</option><option value="month">Mois en cours</option><option value="year">Année en cours</option></select></div>
      {loading?<div className="report-loading"><div className="loader"/><span>Calcul des indicateurs…</span></div>:<>
        <div className="stats-grid report-stats">
          <div className="stat-card"><div className="stat-icon orange"><TrendingUp size={19}/></div><span className="stat-label">Ventes enregistrées</span><strong>{money(sales)}</strong><small>{validOrders.length} commande(s), hors annulations</small></div>
          <div className="stat-card"><div className="stat-icon green"><CreditCard size={19}/></div><span className="stat-label">Paiements encaissés</span><strong>{money(collected)}</strong><small>{data.payments.length} règlement(s) reçu(s)</small></div>
          <div className="stat-card"><div className="stat-icon red"><CircleDollarSign size={19}/></div><span className="stat-label">Dépenses</span><strong>{money(expenses)}</strong><small>{data.expenses.length} dépense(s) enregistrée(s)</small></div>
          <div className="stat-card"><div className="stat-icon blue"><Activity size={19}/></div><span className="stat-label">Encaissements − dépenses</span><strong>{money(net)}</strong><small>Solde des flux de la période</small></div>
        </div>
        <div className="report-secondary"><div><span>Panier moyen</span><b>{money(average)}</b></div><div><span>Montant moyen encaissé par paiement</span><b>{money(data.payments.length?collected/data.payments.length:0)}</b></div></div>
      </>}
    </section>
    {!loading&&<div className="reports-grid">
      <section className="section-card"><div className="section-head"><div><h2>Ventes par jour</h2><p>Montant total des commandes enregistrées.</p></div></div>
        {!daily.length?<Empty icon={BarChart3} title="Pas encore de ventes" text="Les ventes apparaîtront ici dès qu'une commande sera enregistrée."/>:<div className="report-bars">{daily.map(([day,value])=><div className="report-bar-row" key={day}><span>{new Intl.DateTimeFormat("fr-FR",{day:"2-digit",month:"short"}).format(new Date(day+"T12:00:00"))}</span><div className="report-bar-track"><i style={{width:((value/maxDaily)*100)+"%"}}/></div><b>{money(value)}</b></div>)}</div>}
      </section>
      <section className="section-card"><div className="section-head"><div><h2>Meilleures ventes</h2><p>Produits classés par quantité vendue.</p></div></div>
        {!bestProducts.length?<Empty icon={Package} title="Aucun produit vendu" text="Le classement se remplira avec les commandes."/>:<div className="simple-list">{bestProducts.map(([name,value],index)=><div className="simple-row" key={name}><div className="report-rank">{index+1}</div><div className="recent-info"><b>{name}</b><small>{value.quantity} unité(s) vendue(s)</small></div><div className="recent-right"><b>{money(value.total)}</b></div></div>)}</div>}
      </section>
      <section className="section-card"><div className="section-head"><div><h2>Modes de paiement</h2><p>Répartition des encaissements.</p></div></div>
        {!Object.keys(paymentMethods).length?<Empty icon={CreditCard} title="Aucun paiement" text="Les règlements apparaîtront ici."/>:<div className="simple-list">{Object.entries(paymentMethods).sort((a,b)=>b[1]-a[1]).map(([method,amount])=><div className="simple-row" key={method}><div className="recent-icon"><CreditCard size={17}/></div><div className="recent-info"><b>{method}</b><small>{collected?Math.round(amount/collected*100):0}% des encaissements</small></div><div className="recent-right"><b>{money(amount)}</b></div></div>)}</div>}
      </section>
      <section className="section-card"><div className="section-head"><div><h2>Dépenses récentes</h2><p>Les dernières dépenses de la période.</p></div></div>
        {!data.expenses.length?<Empty icon={CircleDollarSign} title="Aucune dépense" text="Les dépenses enregistrées apparaîtront ici."/>:<div className="simple-list">{[...data.expenses].sort((a,b)=>String(b.expense_date).localeCompare(String(a.expense_date))).slice(0,6).map(expense=><div className="simple-row" key={expense.id}><div className="recent-info"><b>{expense.title}</b><small>{expense.category} · {dateLabel(expense.expense_date)}</small></div><div className="recent-right"><b>{money(expense.amount)}</b></div></div>)}</div>}
      </section>
    </div>}
  </div>;
}

function Overview({maquis,products,orders,expenses,tables,todayTotal,todayOrders,lowStock,setPage}) {
  const totalStock = products.filter(p=>p.track_stock).reduce((s,p)=>s+Number(p.stock_quantity||0),0);
  const stats=[
    {label:"Ventes du jour",value:money(todayTotal),hint:`${todayOrders.length} commande(s) aujourd'hui`,icon:TrendingUp,tone:"orange"},
    {label:"Produits actifs",value:products.filter(p=>p.active).length,hint:"Dans votre catalogue",icon:Package,tone:"blue"},
    {label:"Tables",value:tables.length,hint:`${tables.filter(t=>t.status==="occupied").length} occupée(s)`,icon:Table2,tone:"green"},
    {label:"Alertes de stock",value:lowStock.length,hint:"Produits à réapprovisionner",icon:Boxes,tone:"red"}
  ];
  return <div className="overview">
    <div className="welcome-row"><div><span className="eyebrow">VOTRE ESPACE DE GESTION</span><h2>Bonjour{maquis.owner_name?`, ${maquis.owner_name.split(" ")[0]}`:""} 👋</h2><p>Voici ce qui se passe dans <b>{maquis.business_name}</b>.</p></div><div className="trial-chip"><span className="pulse-dot"/>{maquis.subscription_status==="trial"?"Période d'essai":maquis.subscription_status==="active"?"Abonnement actif":"Accès suspendu"}</div></div>
    <div className="stats-grid">{stats.map(s=><div className="stat-card" key={s.label}><div className={`stat-icon ${s.tone}`}><s.icon size={20}/></div><span className="stat-label">{s.label}</span><strong>{s.value}</strong><small>{s.hint}</small></div>)}</div>
    <div className="dashboard-grid"><section className="panel recent-panel"><div className="panel-head"><div><h3>Commandes récentes</h3><p>Les dernières activités enregistrées</p></div><button className="text-btn" onClick={()=>setPage("orders")}>Tout voir <ArrowUpRight size={15}/></button></div>{orders.length===0?<Empty icon={ShoppingBag} title="Aucune commande pour le moment" text="Les commandes apparaîtront ici dès leur enregistrement."/>:<div className="recent-list">{orders.slice(0,5).map(o=><div className="recent-row" key={o.id}><div className="recent-icon"><ShoppingBag size={17}/></div><div className="recent-info"><b>Commande #{String(o.id).slice(0,8)}</b><small>{dateLabel(o.created_at)}</small></div><div className="recent-right"><b>{money(o.total)}</b><small className={`status ${o.status}`}>{orderStatusLabel(o.status)}</small></div></div>)}</div>}</section>
      <section className="panel stock-panel"><div className="panel-head"><div><h3>Stock à surveiller</h3><p>Produits sous le seuil d'alerte</p></div><button className="text-btn" onClick={()=>setPage("stock")}>Voir <ArrowUpRight size={15}/></button></div>{lowStock.length===0?<div className="stock-ok"><div className="stock-ok-icon"><Check/></div><b>Tout va bien !</b><span>Aucune alerte de stock détectée.</span></div>:lowStock.slice(0,5).map(p=><div className="stock-row" key={p.id}><div><b>{p.name}</b><small>Seuil : {p.low_stock_threshold} {p.unit}</small></div><span className="stock-count">{p.stock_quantity} {p.unit}</span></div>)}</section></div>
    <div className="quick-actions"><button onClick={()=>setPage("products")}><span><Plus/></span><b>Ajouter un produit</b><small>Compléter le catalogue</small></button><button onClick={()=>setPage("categories")}><span><Tag/></span><b>Créer une catégorie</b><small>Organiser les articles</small></button><button onClick={()=>setPage("tables")}><span><Table2/></span><b>Gérer les tables</b><small>Organiser la salle</small></button></div>
  </div>;
}

function ProductTable({products,categories,onEdit,onToggleActive,stockOnly=false}) {
  if(!products.length) return <Empty icon={Package} title={stockOnly?"Aucun produit avec suivi de stock":"Aucun produit enregistré"} text={stockOnly?"Activez le suivi du stock sur vos produits.":"Ajoutez vos premiers produits pour commencer votre catalogue."}/>;
  return <div className="table-wrap"><table><thead><tr><th>PRODUIT</th><th>CATÉGORIE</th><th>PRIX DE VENTE</th><th>STOCK</th><th>STATUT</th>{!stockOnly&&<th></th>}</tr></thead><tbody>{products.map(p=>{const c=categories.find(c=>c.id===p.category_id);const low=p.track_stock&&Number(p.stock_quantity)<=Number(p.low_stock_threshold);return <tr key={p.id}><td><div className="product-cell"><div className="product-thumb"><Package size={17}/></div><div><b>{p.name}</b><small>{p.sku||p.unit}</small></div></div></td><td>{c?.name||<span className="muted">—</span>}</td><td><b>{money(p.sale_price)}</b></td><td>{p.track_stock?<span className={low?"stock-low":"stock-good"}>{p.stock_quantity} {p.unit}</span>:<span className="muted">Non suivi</span>}</td><td><span className={`active-pill ${p.active?"on":"off"}`}>{p.active?"Actif":"Inactif"}</span></td>{!stockOnly&&<td><div className="row-actions"><button className="icon-btn" onClick={()=>onEdit(p)} title="Modifier"><Edit3 size={16}/></button><button className="btn outline" onClick={()=>onToggleActive(p)}>{p.active?"Désactiver":"Réactiver"}</button></div></td>}</tr>})}</tbody></table></div>;
}

function OrdersPanel({promotions,packagings,orders,ordersHasMore,ordersLoadingMore,onLoadMore,products,tables,onCreate}) {
  const [items,setItems] = useState([]);
  const [productId,setProductId] = useState("");
  const [packagingId,setPackagingId] = useState("");
  const [quantity,setQuantity] = useState("1");
  const [orderType,setOrderType] = useState("dine_in");
  const [tableId,setTableId] = useState("");
  const [customer,setCustomer] = useState("");
  const [phone,setPhone] = useState("");
  const [notes,setNotes] = useState("");
  const [discount,setDiscount] = useState("0");
  const [saving,setSaving] = useState(false);
  const [validationError,setValidationError] = useState("");
  const selectedProduct=products.find(p=>p.id===productId);
  const selectedPackaging=packagings.find(p=>p.id===packagingId&&p.product_id===productId&&p.active);
  const fractionalQuantity=!selectedPackaging&&isFractionalUnit(selectedProduct?.unit);
  const total = items.reduce((sum,x)=>sum+Number(x.lineTotal||0),0);
  function addItem() {
    const product=products.find(p=>p.id===productId), qty=Number(quantity);
    if(!product) return setValidationError("Choisissez un produit avant de l'ajouter.");
    if(!Number.isFinite(qty)||qty<=0) return setValidationError("La quantité doit être supérieure à zéro.");
    const packaging=packagingId?packagings.find(p=>p.id===packagingId&&p.product_id===product.id&&p.active):null;
    if(packagingId&&!packaging) return setValidationError("Le conditionnement choisi n'est plus disponible.");
    if((packaging||!isFractionalUnit(product.unit))&&!Number.isInteger(qty)) return setValidationError("Pour ce produit ou ce conditionnement, indiquez un nombre entier.");
    const baseQty=packaging?qty*Number(packaging.units_per_package):qty;
    const existing=items.find(x=>x.product_id===product.id&&(x.packaging_id||"")===(packaging?.id||""));
    const currentBase=items.filter(x=>x.product_id===product.id).reduce((sum,x)=>sum+Number(x.baseQuantity||x.quantity),0);
    if(product.track_stock && currentBase+baseQty>Number(product.stock_quantity)) return setValidationError("Stock insuffisant. Quantité disponible : "+product.stock_quantity+" "+product.unit+".");
    const now=new Date();
    const promotion=product.is_beverage?promotions.find(p=>p.product_id===product.id&&p.active&&(!p.starts_at||new Date(p.starts_at)<=now)&&(!p.ends_at||new Date(p.ends_at)>now)):null;
    const lineTotalFor=(baseCount,packageCount)=>{
      const regular=packaging&&packaging.sale_price!==null&&packaging.sale_price!==undefined
        ? packageCount*Number(packaging.sale_price)
        : baseCount*Number(product.sale_price);
      if(!promotion) return regular;
      const promoCount=Math.floor(baseCount/Number(promotion.quantity_required));
      const remainder=baseCount%Number(promotion.quantity_required);
      const promoTotal=promoCount*Number(promotion.promotional_price)+remainder*Number(product.sale_price);
      return promoCount>0?Math.min(regular,promoTotal):regular;
    };
    const nextQuantity=qty+Number(existing?.quantity||0);
    const nextBaseQty=baseQty+Number(existing?.baseQuantity||0);
    const promoCount=promotion?Math.floor(nextBaseQty/Number(promotion.quantity_required)):0;
    const regularNextTotal=packaging&&packaging.sale_price!==null&&packaging.sale_price!==undefined
      ? nextQuantity*Number(packaging.sale_price)
      : nextBaseQty*Number(product.sale_price);
    const promotionLabel=promoCount>0&&lineTotalFor(nextBaseQty,nextQuantity)<regularNextTotal?promotion.quantity_required+" pour "+money(promotion.promotional_price):"";
    setItems(old=>{
      const found=old.find(x=>x.product_id===product.id&&(x.packaging_id||"")===(packaging?.id||""));
      return found
        ? old.map(x=>x.product_id===product.id&&(x.packaging_id||"")===(packaging?.id||"")?{...x,quantity:nextQuantity,baseQuantity:nextBaseQty,lineTotal:lineTotalFor(nextBaseQty,nextQuantity),promotionLabel}:x)
        : [...old,{product_id:product.id,name:product.name,price:Number(product.sale_price),quantity:qty,baseQuantity:baseQty,
          packaging_id:packaging?.id||null,packaging_name:packaging?.name||"",units_per_package:packaging?.units_per_package||1,
          lineTotal:lineTotalFor(baseQty,qty),promotionLabel,unit:product.unit,track_stock:product.track_stock,stock:Number(product.stock_quantity)}];
    });
    setValidationError("");setProductId("");setPackagingId("");setQuantity("1");
  }
  async function submit(e) {
    e.preventDefault();
    if(!items.length) return;
    const discountAmount=Number(discount||0);
    if(!Number.isFinite(discountAmount)||discountAmount<0||!Number.isInteger(discountAmount)||discountAmount>total) {
      setValidationError("La remise doit être un montant entier en FCFA, positif ou nul, et ne pas dépasser le total.");
      return;
    }
    setValidationError("");
    setSaving(true);
    const ok=await onCreate({items:items.map(x=>({product_id:x.product_id,quantity:x.quantity,packaging_id:x.packaging_id||null})),order_type:orderType,table_id:orderType==="dine_in"?tableId:null,customer_name:customer,customer_phone:phone,notes,discount:Number(discount||0)});
    if(ok){setItems([]);setTableId("");setCustomer("");setPhone("");setNotes("");setDiscount("0");}
    setSaving(false);
  }
  return <div className="orders-layout">
    <section className="section-card order-create"><div className="section-head"><div><h2>Nouvelle commande</h2><p>Les prix et les stocks sont vérifiés directement par la base de données.</p></div></div>
      <div className="form-row"><label className="field"><span>Type de commande</span><select value={orderType} onChange={e=>{setOrderType(e.target.value);setTableId("");}}><option value="dine_in">Sur place</option><option value="takeaway">À emporter</option><option value="delivery">Livraison</option></select></label>{orderType==="dine_in"&&<label className="field"><span>Table (facultatif)</span><select value={tableId} onChange={e=>setTableId(e.target.value)}><option value="">Sans table</option>{tables.filter(t=>t.status==="available").map(t=><option key={t.id} value={t.id}>{t.table_name} · {t.capacity} places</option>)}</select></label>}</div>
      <div className="form-row"><label className="field"><span>Produit</span><select value={productId} onChange={e=>{setProductId(e.target.value);setPackagingId("");}}><option value="">Choisir un produit</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} — {money(p.sale_price)}{p.track_stock?` (stock ${p.stock_quantity})`:""}</option>)}</select></label><label className="field"><span>{selectedPackaging?"Nombre de conditionnements":"Quantité"}</span><input type="number" min={fractionalQuantity?"0.01":"1"} step={fractionalQuantity?"0.01":"1"} value={quantity} onChange={e=>setQuantity(e.target.value)}/></label></div>
      {selectedProduct?.is_beverage&&<div className="form-row"><label className="field"><span>Conditionnement de vente</span><select value={packagingId} onChange={e=>setPackagingId(e.target.value)}><option value="">À l'unité</option>{packagings.filter(p=>p.product_id===selectedProduct.id&&p.active).map(p=><option key={p.id} value={p.id}>{p.name} · {p.units_per_package} {selectedProduct.unit}{p.supplier_id?" · Dépôt spécifique":""}{p.sale_price? " · "+money(p.sale_price):""}</option>)}</select></label></div>}
      {selectedPackaging&&<small className="form-hint">1 {selectedPackaging.name} = {selectedPackaging.units_per_package} {selectedProduct.unit}. Le stock sera diminué de ce nombre d'unités.</small>}
      <button className="btn outline" type="button" onClick={addItem} disabled={!productId}>Ajouter à la commande <Plus size={16}/></button>
      {validationError&&<div className="alert error">{validationError}</div>}
      {items.length>0&&<div className="cart-list">{items.map(x=><div className="cart-row" key={x.product_id+(x.packaging_id||"unit")}><div><b>{x.name}</b><small>{x.packaging_name?`${x.quantity} × ${x.packaging_name} (${x.baseQuantity} ${x.unit})`:`${x.quantity} × ${money(x.price)}`}{x.promotionLabel?` · Offre ${x.promotionLabel}`:""}</small></div><strong>{money(x.lineTotal)}</strong><button className="icon-btn danger" type="button" onClick={()=>setItems(old=>old.filter(i=>!(i.product_id===x.product_id&&(i.packaging_id||"")===(x.packaging_id||""))))}><Trash2 size={15}/></button></div>)}</div>}
      <div className="form-row"><Field label="Nom du client (facultatif)" value={customer} onChange={setCustomer}/><Field label="Téléphone (facultatif)" value={phone} onChange={setPhone}/></div>
      <div className="form-row"><Field label="Remise (FCFA)" type="number" min="0" step="1" value={discount} onChange={setDiscount}/><Field label="Note (facultatif)" value={notes} onChange={setNotes}/></div>
      <div className="order-total"><span>Total estimé</span><b>{money(Math.max(0,total-Number(discount||0)))}</b></div>
      <button className="btn primary full" disabled={saving||!items.length||Number(discount)<0||!Number.isInteger(Number(discount||0))||Number(discount)>total} onClick={submit}>{saving?"Enregistrement…":"Enregistrer la commande"}</button>
    </section>
    <section className="section-card"><div className="section-head"><div><h2>Historique des commandes</h2><p>Consultez toutes les commandes enregistrées.</p></div></div>{!orders.length?<Empty icon={ShoppingBag} title="Aucune commande" text="Les commandes enregistrées apparaîtront ici."/>:<div className="simple-list">{orders.map(o=><div className="simple-row" key={o.id}><div className="recent-icon"><ShoppingBag size={17}/></div><div className="recent-info"><b>Commande #{o.order_number||String(o.id).slice(0,8)}</b><small>{o.customer_name||({dine_in:"Sur place",takeaway:"À emporter",delivery:"Livraison"}[o.order_type]||"Commande")} · {dateLabel(o.created_at)}</small></div><div className="recent-right"><b>{money(o.total)}</b><small className={`status ${o.status}`}>{orderStatusLabel(o.status)}</small></div></div>)}</div>}{ordersHasMore&&<div className="load-more-wrap" style={{display:"flex",justifyContent:"center",marginTop:16}}><button className="btn outline" onClick={onLoadMore} disabled={ordersLoadingMore}>{ordersLoadingMore?"Chargement…":"Afficher plus"}</button></div>}</section>
  </div>;
}

function DataPlaceholder({title,text,items,icon:Icon}) {
  return <section className="section-card"><div className="section-head"><div><h2>{title}</h2><p>{text}</p></div></div>{!items.length?<Empty icon={Icon} title="Aucune donnée à afficher" text="Cette section se remplira lorsque les opérations correspondantes seront enregistrées."/>:<div className="simple-list">{items.map((x,i)=><div className="simple-row" key={i}><div className="recent-icon"><Icon size={17}/></div><div className="recent-info"><b>{x.title}</b><small>{x.sub}</small></div><div className="recent-right"><b>{x.amount||""}</b><small>{x.status||""}</small></div></div>)}</div>}</section>;
}
function Empty({icon:Icon,title,text}) {return <div className="empty-state"><div className="empty-icon"><Icon size={22}/></div><b>{title}</b><p>{text}</p></div>}
function Modal({title,onClose,children,error}) {return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div className="modal"><div className="modal-head"><h3>{title}</h3><button className="icon-btn" onClick={onClose}><X/></button></div>{error&&<div className="alert error" role="alert">{error}</div>}{children}</div></div>}
