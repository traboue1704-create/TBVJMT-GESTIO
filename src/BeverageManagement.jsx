import React, { useEffect, useMemo, useState } from "react";
import { Archive, Beer, Boxes, CheckCircle2, CircleDollarSign, Package, Plus, RotateCcw, Truck, Users } from "lucide-react";
import { supabase } from "./lib/supabase";

const money = value => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(Number(value || 0)) + " F";
const dateLabel = value => value ? new Intl.DateTimeFormat("fr-FR", { day:"2-digit", month:"short", year:"numeric" }).format(new Date(value)) : "—";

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

export default function BeverageManagement({ maquis, products, staff, onRefresh, onNotify }) {
  const [tab, setTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [packagings, setPackagings] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [deliveryItems, setDeliveryItems] = useState([]);
  const [balances, setBalances] = useState([]);
  const [returns, setReturns] = useState([]);
  const [depositMovements, setDepositMovements] = useState([]);
  const [promotions, setPromotions] = useState([]);
  const [deliveriesVisible, setDeliveriesVisible] = useState(20);
  const [returnsVisible, setReturnsVisible] = useState(20);
  const [supplierForm, setSupplierForm] = useState({id:"",name:"",phone:"",address:"",notes:""});
  const [packagingForm, setPackagingForm] = useState({id:"",product_id:"",supplier_id:"",name:"",units_per_package:"12",sale_price:""});
  const [beverageForm, setBeverageForm] = useState({product_id:"",unit:"bouteille",container_type:"returnable"});
  const [deliveryForm, setDeliveryForm] = useState({supplier_id:"",product_id:"",packaging_id:"",delivery_date:new Date().toISOString().slice(0,10),reference:"",package_quantity:"1",purchase_total:"",deposit_paid:"0",deposit_recovered:"0",empty_bottles_returned:"0",notes:""});
  const [returnForm, setReturnForm] = useState({supplier_id:"",product_id:"",empty_quantity:"",full_units_received:"0",return_mode:"exchange",deposit_recovered:"0",notes:""});
  const [promotionForm, setPromotionForm] = useState({id:"",product_id:"",quantity_required:"3",promotional_price:"1000",starts_at:"",ends_at:"",active:true});

  const beverageProducts = useMemo(() => products.filter(p => p.is_beverage && p.active), [products]);
  const returnableProducts = useMemo(() => products.filter(p => p.is_beverage && p.container_type==="returnable" && (p.active || Number(balances.find(b=>b.product_id===p.id)?.empty_quantity||0)>0)), [products,balances]);
  const containerProducts = useMemo(() => products.filter(p => p.is_beverage && p.container_type==="returnable" && (p.active || Number(balances.find(b=>b.product_id===p.id)?.empty_quantity||0)>0)), [products,balances]);
  const selectedBeverage = beverageProducts.find(p => p.id === beverageForm.product_id);
  const deliveryProduct = beverageProducts.find(p => p.id === deliveryForm.product_id);
  const deliveryPackaging = packagings.find(p => p.id === deliveryForm.packaging_id && p.product_id === deliveryForm.product_id);
  const deliveryBalance = balances.find(b => b.product_id === deliveryForm.product_id)?.empty_quantity || 0;
  const returnBalance = balances.find(b => b.product_id === returnForm.product_id)?.empty_quantity || 0;
  const deliveryBaseQuantity = Number(deliveryForm.package_quantity || 0) * Number(deliveryPackaging?.units_per_package || 0);
  const isManager = !staff || staff.role === "manager";

  useEffect(() => { loadAll(); }, [maquis?.id]);

  useEffect(() => {
    if (!beverageForm.product_id && beverageProducts.length) {
      const p = beverageProducts[0];
      setBeverageForm({product_id:p.id,unit:p.unit || "bouteille",container_type:p.container_type || "none"});
    }
  }, [beverageProducts]);

  useEffect(() => {
    const options = packagings.filter(p => p.product_id === deliveryForm.product_id && p.active && (!p.supplier_id || p.supplier_id === deliveryForm.supplier_id));
    if (!options.some(p => p.id === deliveryForm.packaging_id)) {
      setDeliveryForm(f => ({...f,packaging_id:options[0]?.id || ""}));
    }
  }, [deliveryForm.product_id, deliveryForm.supplier_id, packagings]);

  useEffect(() => {
    const active = promotions.find(p => p.product_id === promotionForm.product_id && p.active);
    if (active && promotionForm.id !== active.id) {
      setPromotionForm({id:active.id,product_id:active.product_id,quantity_required:String(active.quantity_required),promotional_price:String(active.promotional_price),starts_at:toLocalInput(active.starts_at),ends_at:toLocalInput(active.ends_at),active:active.active});
    }
  }, [promotionForm.product_id, promotions]);

  function toLocalInput(value) {
    if (!value) return "";
    const date = new Date(value);
    return new Date(date.getTime() - date.getTimezoneOffset()*60000).toISOString().slice(0,16);
  }

  async function loadAll() {
    if (!maquis?.id) return;
    setLoading(true);
    try {
      const [pk, su, de, di, ba, re, dm, pr] = await Promise.all([
        fetchAllPages(()=>supabase.from("product_packagings").select("*").eq("maquis_id",maquis.id).order("created_at",{ascending:false}).order("id",{ascending:false})),
        fetchAllPages(()=>supabase.from("suppliers").select("*").eq("maquis_id",maquis.id).order("name").order("id")),
        fetchAllPages(()=>supabase.from("supplier_deliveries").select("*").eq("maquis_id",maquis.id).order("delivery_date",{ascending:false}).order("created_at",{ascending:false}).order("id",{ascending:false})),
        fetchAllPages(()=>supabase.from("supplier_delivery_items").select("*").eq("maquis_id",maquis.id).order("created_at",{ascending:false}).order("id",{ascending:false})),
        fetchAllPages(()=>supabase.from("beverage_container_balances").select("*").eq("maquis_id",maquis.id).order("product_id")),
        fetchAllPages(()=>supabase.from("supplier_container_returns").select("*").eq("maquis_id",maquis.id).order("return_date",{ascending:false}).order("created_at",{ascending:false}).order("id",{ascending:false})),
        fetchAllPages(()=>supabase.from("supplier_deposit_movements").select("*").eq("maquis_id",maquis.id).order("created_at",{ascending:false}).order("id",{ascending:false})),
        fetchAllPages(()=>supabase.from("product_promotions").select("*").eq("maquis_id",maquis.id).order("created_at",{ascending:false}).order("id",{ascending:false}))
      ]);
      setPackagings(pk || []);
      setSuppliers(su || []);
      setDeliveries(de || []);
      setDeliveryItems(di || []);
      setBalances(ba || []);
      setReturns(re || []);
      setDepositMovements(dm || []);
      setPromotions(pr || []);
    } catch (error) {
      console.error("Chargement de la gestion des boissons impossible :", error);
      onNotify("Impossible de charger les données des boissons. Vérifiez vos droits et votre connexion.");
    } finally { setLoading(false); }
  }

  async function runSave(action, successMessage) {
    setSaving(true);
    try {
      await action();
      await loadAll();
      if (onRefresh) await onRefresh();
      onNotify(successMessage);
    } catch (error) {
      console.error(error);
      const raw = String(error?.message || "");
      onNotify(/row-level security|permission|not authorized/i.test(raw) ? "Vous n'avez pas l'autorisation d'effectuer cette opération." : raw || "Une erreur est survenue. Réessayez.");
    } finally { setSaving(false); }
  }

  async function saveBeverage(e) {
    e.preventDefault();
    if (!beverageForm.product_id) return onNotify("Choisissez un produit.");
    const p = products.find(x => x.id === beverageForm.product_id);
    if (!p) return onNotify("Produit introuvable.");
    await runSave(async () => {
      const {error} = await supabase.from("products").update({
        is_beverage:true,
        unit:beverageForm.unit.trim() || "bouteille",
        container_type:beverageForm.container_type,track_stock:true
      }).eq("id",p.id).eq("maquis_id",maquis.id);
      if (error) throw error;
    }, "Configuration de la boisson enregistrée.");
  }

  async function disableBeverage(product) {
    const emptyBalance = Number(balances.find(b=>b.product_id===product.id)?.empty_quantity||0);
    if (emptyBalance > 0) return onNotify("Retournez d'abord les "+emptyBalance+" bouteille(s) vide(s) de ce produit au fournisseur.");
    if (!window.confirm("Retirer « "+product.name+" » de la gestion des boissons ? Son stock et son historique seront conservés.")) return;
    await runSave(async () => {
      const {error} = await supabase.from("products").update({is_beverage:false,container_type:"none"}).eq("id",product.id).eq("maquis_id",maquis.id);
      if (error) throw error;
    }, "Produit retiré de la gestion des boissons. Son historique est conservé.");
  }

  async function saveSupplier(e) {
    e.preventDefault();
    if (!supplierForm.name.trim()) return onNotify("Indiquez le nom du fournisseur.");
    await runSave(async () => {
      const payload = {maquis_id:maquis.id,name:supplierForm.name.trim(),phone:supplierForm.phone.trim()||null,address:supplierForm.address.trim()||null,notes:supplierForm.notes.trim()||null};
      const query = supplierForm.id
        ? supabase.from("suppliers").update(payload).eq("id",supplierForm.id).eq("maquis_id",maquis.id)
        : supabase.from("suppliers").insert(payload);
      const {error} = await query;
      if (error) throw error;
      setSupplierForm({id:"",name:"",phone:"",address:"",notes:""});
    }, supplierForm.id ? "Fournisseur modifié." : "Fournisseur ajouté.");
  }

  async function toggleSupplier(supplier) {
    await runSave(async () => {
      const {error} = await supabase.from("suppliers").update({active:!supplier.active}).eq("id",supplier.id).eq("maquis_id",maquis.id);
      if (error) throw error;
    }, supplier.active ? "Fournisseur désactivé." : "Fournisseur réactivé.");
  }

  async function savePackaging(e) {
    e.preventDefault();
    const count = Number(packagingForm.units_per_package);
    const salePrice = packagingForm.sale_price === "" ? null : Number(packagingForm.sale_price);
    if (!packagingForm.product_id || !packagingForm.name.trim() || !Number.isInteger(count) || count < 1 || (salePrice !== null && (!Number.isInteger(salePrice) || salePrice <= 0))) return onNotify("Vérifiez le produit, le nom, le nombre d'unités et le prix de vente du conditionnement.");
    await runSave(async () => {
      const payload = {maquis_id:maquis.id,product_id:packagingForm.product_id,supplier_id:packagingForm.supplier_id||null,name:packagingForm.name.trim(),units_per_package:count,sale_price:salePrice};
      const query = packagingForm.id
        ? supabase.from("product_packagings").update(payload).eq("id",packagingForm.id).eq("maquis_id",maquis.id)
        : supabase.from("product_packagings").insert(payload);
      const {error} = await query;
      if (error) throw error;
      setPackagingForm({id:"",product_id:"",supplier_id:"",name:"",units_per_package:"12",sale_price:""});
    }, packagingForm.id ? "Conditionnement modifié." : "Conditionnement ajouté.");
  }

  async function togglePackaging(packaging) {
    await runSave(async () => {
      const {error} = await supabase.from("product_packagings").update({active:!packaging.active}).eq("id",packaging.id).eq("maquis_id",maquis.id);
      if (error) throw error;
    }, packaging.active ? "Conditionnement désactivé." : "Conditionnement réactivé.");
  }

  async function saveDelivery(e) {
    e.preventDefault();
    const packages = Number(deliveryForm.package_quantity);
    const goods = Number(deliveryForm.purchase_total);
    const deposit = Number(deliveryForm.deposit_paid || 0);
    const recovered = Number(deliveryForm.deposit_recovered || 0);
    const empties = Number(deliveryForm.empty_bottles_returned || 0);
    if (!deliveryForm.supplier_id || !deliveryForm.product_id || !deliveryForm.packaging_id) return onNotify("Choisissez un fournisseur, une boisson et un conditionnement.");
    if (!Number.isInteger(packages) || packages <= 0 || !Number.isInteger(goods) || goods < 0 || !Number.isInteger(deposit) || deposit < 0 || !Number.isInteger(recovered) || recovered < 0 || !Number.isInteger(empties) || empties < 0) return onNotify("Vérifiez les quantités et les montants. Les montants doivent être des nombres entiers en FCFA.");
    if (empties > deliveryBalance) return onNotify("Vous ne possédez pas autant de bouteilles vides.");
    await runSave(async () => {
      const {error} = await supabase.rpc("save_beverage_delivery",{
        p_maquis_id:maquis.id,p_supplier_id:deliveryForm.supplier_id,p_delivery_date:deliveryForm.delivery_date || null,
        p_reference:deliveryForm.reference.trim()||null,p_notes:deliveryForm.notes.trim()||null,
        p_product_id:deliveryForm.product_id,p_packaging_id:deliveryForm.packaging_id,
        p_package_quantity:packages,p_purchase_total:goods,p_deposit_paid:deposit,p_empty_bottles_returned:empties,p_deposit_recovered:recovered
      });
      if (error) throw error;
      setDeliveryForm(f=>({...f,package_quantity:"1",purchase_total:"",deposit_paid:"0",deposit_recovered:"0",empty_bottles_returned:"0",reference:"",notes:""}));
    }, "Approvisionnement enregistré. Le stock et l'historique ont été actualisés.");
  }

  async function saveReturn(e) {
    e.preventDefault();
    const empty = Number(returnForm.empty_quantity);
    const full = Number(returnForm.full_units_received || 0);
    const recovered = Number(returnForm.deposit_recovered || 0);
    if (!returnForm.supplier_id || !returnForm.product_id) return onNotify("Choisissez le fournisseur et la boisson.");
    if (!Number.isInteger(empty) || empty <= 0 || !Number.isInteger(full) || full < 0 || !Number.isInteger(recovered) || recovered < 0) return onNotify("Vérifiez les quantités et le montant de consigne.");
    if (empty > returnBalance) return onNotify("Le nombre de bouteilles vides dépasse le stock disponible.");
    await runSave(async () => {
      const {error} = await supabase.rpc("record_supplier_container_return",{
        p_maquis_id:maquis.id,p_supplier_id:returnForm.supplier_id,p_product_id:returnForm.product_id,
        p_empty_quantity:empty,p_full_units_received:full,p_return_mode:isManager?returnForm.return_mode:"exchange",
        p_deposit_recovered:isManager?recovered:0,p_notes:returnForm.notes.trim()||null
      });
      if (error) throw error;
      setReturnForm(f=>({...f,empty_quantity:"",full_units_received:"0",deposit_recovered:"0",notes:""}));
    }, "Retour enregistré. Les bouteilles vides et le stock ont été actualisés.");
  }

  async function savePromotion(e) {
    e.preventDefault();
    const quantity = Number(promotionForm.quantity_required);
    const price = Number(promotionForm.promotional_price);
    const product = beverageProducts.find(p=>p.id===promotionForm.product_id);
    if (!product || !Number.isInteger(quantity) || quantity < 2 || !Number.isInteger(price) || price <= 0) return onNotify("Vérifiez le produit, la quantité et le prix promotionnel.");
    if (price >= quantity * Number(product.sale_price)) return onNotify("Le prix promotionnel doit être inférieur au prix normal de la quantité concernée.");
    await runSave(async () => {
      const payload = {maquis_id:maquis.id,product_id:product.id,quantity_required:quantity,promotional_price:price,
        starts_at:promotionForm.starts_at ? new Date(promotionForm.starts_at).toISOString() : null,
        ends_at:promotionForm.ends_at ? new Date(promotionForm.ends_at).toISOString() : null,active:true};
      const query = promotionForm.id
        ? supabase.from("product_promotions").update(payload).eq("id",promotionForm.id).eq("maquis_id",maquis.id)
        : supabase.from("product_promotions").insert(payload);
      const {error} = await query;
      if (error) throw error;
      setPromotionForm(f=>({...f,id:"",quantity_required:"3",promotional_price:"1000",starts_at:"",ends_at:""}));
    }, promotionForm.id ? "Promotion modifiée." : "Promotion créée.");
  }

  async function deactivatePromotion(promotion) {
    if (!window.confirm("Désactiver cette promotion ? Les anciennes commandes resteront inchangées.")) return;
    await runSave(async () => {
      const {error} = await supabase.from("product_promotions").update({active:false}).eq("id",promotion.id).eq("maquis_id",maquis.id);
      if (error) throw error;
    }, "Promotion désactivée.");
  }

  const activePromotions = promotions.filter(p=>p.active && (!p.starts_at || new Date(p.starts_at)<=new Date()) && (!p.ends_at || new Date(p.ends_at)>new Date()));
  const depositBySupplier = suppliers.map(s => {
    const movements = depositMovements.filter(m=>m.supplier_id===s.id);
    const paid = movements.filter(m=>m.movement_type==="paid").reduce((n,m)=>n+Number(m.amount),0);
    const recovered = movements.filter(m=>m.movement_type!=="paid").reduce((n,m)=>n+Number(m.amount),0);
    return {...s,depositPaid:paid,depositRecovered:recovered,depositBalance:paid-recovered};
  });
  const deliveryDeposit = id => {
    const movements=depositMovements.filter(m=>m.delivery_id===id);
    return {
      paid:movements.filter(m=>m.movement_type==="paid").reduce((n,m)=>n+Number(m.amount),0),
      recovered:movements.filter(m=>m.movement_type!=="paid").reduce((n,m)=>n+Number(m.amount),0)
    };
  };
  const returnDeposit = id => depositMovements.filter(m=>m.return_id===id).reduce((n,m)=>n+Number(m.amount),0);
  const tabButton = (id,label,Icon) => <button type="button" className={tab===id?"btn primary":"btn outline"} onClick={()=>setTab(id)}><Icon size={15}/>{label}</button>;

  if (loading) return <section className="section-card"><p>Chargement de la gestion des boissons…</p></section>;

  return <div className="beverage-management">
    <section className="section-card">
      <div className="section-head"><div><h2>Gestion des boissons</h2><p>Approvisionnements, conditionnements, bouteilles consignées et promotions propres à ce maquis.</p></div></div>
      <div className="beverage-tabs">{tabButton("overview","Vue d'ensemble",Boxes)}{tabButton("products","Produits et conditionnements",Package)}{tabButton("suppliers","Fournisseurs",Users)}{tabButton("purchases","Approvisionnements",Truck)}{tabButton("returns","Retours et consignes",RotateCcw)}{tabButton("promotions","Promotions",CircleDollarSign)}</div>
    </section>

    {tab==="overview" && <>
      <div className="beverage-summary-grid">
        <div className="stat-card"><span className="stat-label">Boissons configurées</span><strong>{beverageProducts.length}</strong><small>Produits suivis en bouteilles ou canettes</small></div>
        <div className="stat-card"><span className="stat-label">Fournisseurs actifs</span><strong>{suppliers.filter(s=>s.active).length}</strong><small>Dépôts enregistrés</small></div>
        <div className="stat-card"><span className="stat-label">Promotions actives</span><strong>{activePromotions.length}</strong><small>Offres en cours</small></div>
        <div className="stat-card"><span className="stat-label">Bouteilles vides</span><strong>{balances.reduce((n,b)=>n+Number(b.empty_quantity),0)}</strong><small>À remettre aux fournisseurs</small></div>
      </div>
      <section className="section-card"><div className="section-head"><div><h2>Solde des contenants vides</h2><p>Les bouteilles consignées sont suivies séparément des canettes jetables.</p></div></div>
        {!beverageProducts.length ? <p className="muted">Configurez d'abord vos produits dans « Produits et conditionnements ».</p> : <div className="simple-list">{containerProducts.map(p=>{const b=balances.find(x=>x.product_id===p.id);return <div className="simple-row" key={p.id}><div className="recent-info"><b>{p.name}</b><small>{p.container_type==="returnable"?"Bouteilles consignées":p.container_type==="disposable"?"Contenant jetable":"Sans suivi de contenant"}</small></div><div className="recent-right"><b>{p.container_type==="returnable"?Number(b?.empty_quantity||0)+" "+p.unit+" vide(s)":"—"}</b></div></div>})}</div>}
      </section>
      <section className="section-card"><div className="section-head"><div><h2>Derniers approvisionnements</h2><p>Les 10 dernières livraisons enregistrées.</p></div><button className="btn outline" onClick={()=>setTab("purchases")}>Voir l'historique</button></div>
        {!deliveries.length?<p className="muted">Aucun approvisionnement enregistré.</p>:<div className="simple-list">{deliveries.slice(0,10).map(d=>{const s=suppliers.find(x=>x.id===d.supplier_id);const item=deliveryItems.find(x=>x.delivery_id===d.id);const deposits=deliveryDeposit(d.id);return <div className="simple-row" key={d.id}><div className="recent-info"><b>{s?.name||"Fournisseur"} · {item?.product_name||"Boisson"}</b><small>{dateLabel(d.delivery_date)} · {item?.package_quantity||"—"} {item?.packaging_name||"conditionnement"}</small></div><div className="recent-right"><b>{money(d.goods_total)}</b>{isManager&&products.find(p=>p.id===item?.product_id)?.container_type==="returnable"&&<small>Consigne payée : {money(deposits.paid)} · récupérée : {money(deposits.recovered)}</small>}</div></div>})}</div>}
      </section>
    </>}

    {tab==="products" && <div className="beverage-grid">
      <section className="section-card"><div className="section-head"><div><h2>Configurer une boisson</h2><p>Choisissez l'unité réelle suivie dans le stock.</p></div></div>
        <form className="form-stack" onSubmit={saveBeverage}>
          <label className="field"><span>Produit existant</span><select value={beverageForm.product_id} onChange={e=>{const p=products.find(x=>x.id===e.target.value);setBeverageForm({product_id:e.target.value,unit:p?.unit||"bouteille",container_type:p?.container_type||"none"});}} required><option value="">Choisir un produit</option>{products.filter(p=>p.active).map(p=><option key={p.id} value={p.id}>{p.name}{p.is_beverage?" (boisson)":""}</option>)}</select></label>
          <label className="field"><span>Unité de stock</span><select value={beverageForm.unit} onChange={e=>setBeverageForm(f=>({...f,unit:e.target.value}))}><option value="bouteille">Bouteille</option><option value="canette">Canette</option><option value="unité">Unité</option></select></label>
          <label className="field"><span>Type de contenant</span><select value={beverageForm.container_type} onChange={e=>setBeverageForm(f=>({...f,container_type:e.target.value}))}><option value="returnable">Bouteille consignée (à retourner)</option><option value="disposable">Canette ou contenant jetable</option><option value="none">Aucun suivi de contenant</option></select></label>
          <button className="btn primary" disabled={saving||!beverageForm.product_id}>Enregistrer la configuration</button>
        </form>
      </section>
      <section className="section-card"><div className="section-head"><div><h2>Conditionnements d'achat</h2><p>Définissez le nombre de bouteilles ou canettes par casier, carton ou lot.</p></div></div>
        <form className="form-stack" onSubmit={savePackaging}>
          <label className="field"><span>Boisson</span><select value={packagingForm.product_id} onChange={e=>setPackagingForm(f=>({...f,product_id:e.target.value}))} required disabled={!!packagingForm.id}><option value="">Choisir une boisson</option>{beverageProducts.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="field"><span>Fournisseur spécifique (facultatif)</span><select value={packagingForm.supplier_id} onChange={e=>setPackagingForm(f=>({...f,supplier_id:e.target.value}))}><option value="">Disponible chez tous les fournisseurs</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.name}{!s.active?" (désactivé)":""}</option>)}</select></label>
          <label className="field"><span>Nom du conditionnement</span><input value={packagingForm.name} onChange={e=>setPackagingForm(f=>({...f,name:e.target.value}))} placeholder="Ex. Casier, carton, pack" required/></label>
          <label className="field"><span>Nombre d'unités par conditionnement</span><input type="number" min="1" step="1" value={packagingForm.units_per_package} onChange={e=>setPackagingForm(f=>({...f,units_per_package:e.target.value}))} required/></label>
          <label className="field"><span>Prix de vente du conditionnement (FCFA, facultatif)</span><input type="number" min="1" step="1" value={packagingForm.sale_price} onChange={e=>setPackagingForm(f=>({...f,sale_price:e.target.value}))} placeholder="Vide = prix unitaire × quantité"/><small className="form-hint">Vous pouvez fixer un prix spécial pour le casier ou le carton. Sinon, le logiciel calcule le prix avec le tarif à l'unité.</small></label>
          <div className="row"><button className="btn primary" disabled={saving||!packagingForm.product_id}>{packagingForm.id?"Enregistrer les modifications":"Ajouter le conditionnement"}</button>{packagingForm.id&&<button type="button" className="btn outline" onClick={()=>setPackagingForm({id:"",product_id:"",supplier_id:"",name:"",units_per_package:"12",sale_price:""})}>Annuler</button>}</div>
        </form>
        <div className="simple-list">{packagings.map(pk=>{const p=products.find(x=>x.id===pk.product_id);return <div className="simple-row" key={pk.id}><div className="recent-info"><b>{p?.name||"Produit"} · {pk.name}</b><small>{pk.units_per_package} unités par {pk.name}{pk.supplier_id?" · "+(suppliers.find(s=>s.id===pk.supplier_id)?.name||"Dépôt spécifique"):" · Tous fournisseurs"}{pk.sale_price? " · Vente : "+money(pk.sale_price):" · Prix calculé à l'unité"}</small></div><div className="row"><button className="btn outline" onClick={()=>setPackagingForm({id:pk.id,product_id:pk.product_id,supplier_id:pk.supplier_id||"",name:pk.name,units_per_package:String(pk.units_per_package),sale_price:pk.sale_price?String(pk.sale_price):""})}>Modifier</button><button className="btn outline" onClick={()=>togglePackaging(pk)} disabled={saving}>{pk.active?"Désactiver":"Réactiver"}</button></div></div>})}</div>
      </section>
      <section className="section-card"><div className="section-head"><div><h2>Boissons configurées</h2><p>Les stocks restent enregistrés en unités de base.</p></div></div>
        {!beverageProducts.length?<p className="muted">Aucune boisson configurée.</p>:<div className="simple-list">{beverageProducts.map(p=><div className="simple-row" key={p.id}><div className="recent-info"><b>{p.name}</b><small>{p.stock_quantity} {p.unit} · {p.container_type==="returnable"?"Consignée":p.container_type==="disposable"?"Jetable":"Sans contenant"}</small></div><button className="btn outline" onClick={()=>disableBeverage(p)}>Retirer</button></div>)}</div>}
      </section>
    </div>}

    {tab==="suppliers" && <div className="beverage-grid">
      {isManager && <section className="section-card"><div className="section-head"><div><h2>{supplierForm.id?"Modifier le fournisseur":"Ajouter un fournisseur"}</h2><p>Enregistrez les dépôts et leurs coordonnées.</p></div></div>
        <form className="form-stack" onSubmit={saveSupplier}>
          <label className="field"><span>Nom du dépôt / fournisseur</span><input value={supplierForm.name} onChange={e=>setSupplierForm(f=>({...f,name:e.target.value}))} required/></label>
          <label className="field"><span>Téléphone (facultatif)</span><input value={supplierForm.phone} onChange={e=>setSupplierForm(f=>({...f,phone:e.target.value}))}/></label>
          <label className="field"><span>Adresse (facultatif)</span><input value={supplierForm.address} onChange={e=>setSupplierForm(f=>({...f,address:e.target.value}))}/></label>
          <label className="field"><span>Notes (facultatif)</span><textarea value={supplierForm.notes} onChange={e=>setSupplierForm(f=>({...f,notes:e.target.value}))} rows="2"/></label>
          <div className="row"><button className="btn primary" disabled={saving}>{supplierForm.id?"Enregistrer les modifications":"Ajouter le fournisseur"}</button>{supplierForm.id&&<button type="button" className="btn outline" onClick={()=>setSupplierForm({id:"",name:"",phone:"",address:"",notes:""})}>Annuler</button>}</div>
        </form>
      </section>}
      <section className="section-card"><div className="section-head"><div><h2>Fournisseurs enregistrés</h2><p>Leurs achats et leurs retours restent consultables.</p></div></div>
        {!suppliers.length?<p className="muted">Aucun fournisseur enregistré.</p>:<div className="simple-list">{suppliers.map(s=><div className="simple-row" key={s.id}><div className="recent-info"><b>{s.name}</b><small>{s.phone||"Sans téléphone"}{s.address?" · "+s.address:""}</small></div><div className="row">{isManager&&<button className="btn outline" onClick={()=>setSupplierForm({id:s.id,name:s.name,phone:s.phone||"",address:s.address||"",notes:s.notes||""})}>Modifier</button>}{isManager&&<button className="btn outline" onClick={()=>toggleSupplier(s)} disabled={saving}>{s.active?"Désactiver":"Réactiver"}</button>}</div></div>)}</div>}
      </section>
      {isManager&&<section className="section-card"><div className="section-head"><div><h2>Suivi des consignes par fournisseur</h2><p>Montants versés et récupérés. Les retours en échange ne sont pas comptés comme remboursements en espèces.</p></div></div>
        <div className="simple-list">{depositBySupplier.map(s=><div className="simple-row" key={s.id}><div className="recent-info"><b>{s.name}</b><small>Versé : {money(s.depositPaid)} · Récupéré : {money(s.depositRecovered)}</small></div><div className="recent-right"><b>{money(s.depositBalance)}</b><small>Solde net</small></div></div>)}</div>
      </section>}
    </div>}

    {tab==="purchases" && <div className="beverage-grid">
      <section className="section-card"><div className="section-head"><div><h2>Nouvel approvisionnement</h2><p>Le logiciel convertit automatiquement le conditionnement en unités de stock.</p></div></div>
        <form className="form-stack" onSubmit={saveDelivery}>
          <label className="field"><span>Fournisseur</span><select value={deliveryForm.supplier_id} onChange={e=>setDeliveryForm(f=>({...f,supplier_id:e.target.value,packaging_id:""}))} required><option value="">Choisir un fournisseur</option>{suppliers.filter(s=>s.active).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="field"><span>Boisson</span><select value={deliveryForm.product_id} onChange={e=>setDeliveryForm(f=>({...f,product_id:e.target.value,packaging_id:"",empty_bottles_returned:"0"}))} required><option value="">Choisir une boisson</option>{beverageProducts.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="field"><span>Conditionnement reçu</span><select value={deliveryForm.packaging_id} onChange={e=>setDeliveryForm(f=>({...f,packaging_id:e.target.value}))} required><option value="">Choisir un conditionnement</option>{packagings.filter(p=>p.product_id===deliveryForm.product_id&&p.active&&(!p.supplier_id||p.supplier_id===deliveryForm.supplier_id)).map(p=><option key={p.id} value={p.id}>{p.name} · {p.units_per_package} unités</option>)}</select></label>
          <label className="field"><span>Nombre de conditionnements reçus</span><input type="number" min="1" step="1" value={deliveryForm.package_quantity} onChange={e=>setDeliveryForm(f=>({...f,package_quantity:e.target.value}))} required/></label>
          <div className="alert success">Quantité ajoutée au stock : <b>{Number.isFinite(deliveryBaseQuantity)?deliveryBaseQuantity:0} {deliveryProduct?.unit||"unités"}</b></div>
          <label className="field"><span>Montant des boissons (FCFA)</span><input type="number" min="0" step="1" value={deliveryForm.purchase_total} onChange={e=>setDeliveryForm(f=>({...f,purchase_total:e.target.value}))} required/></label>
          {isManager&&deliveryProduct?.container_type==="returnable"&&<label className="field"><span>Consigne payée (FCFA)</span><input type="number" min="0" step="1" value={deliveryForm.deposit_paid} onChange={e=>setDeliveryForm(f=>({...f,deposit_paid:e.target.value}))}/><small className="form-hint">Séparée du prix des boissons. Saisissez 0 si aucune consigne n'a été payée.</small></label>}
          {isManager&&deliveryProduct?.container_type==="returnable"&&<label className="field"><span>Consigne récupérée ou créditée (FCFA)</span><input type="number" min="0" step="1" value={deliveryForm.deposit_recovered} onChange={e=>setDeliveryForm(f=>({...f,deposit_recovered:e.target.value}))}/><small className="form-hint">Montant d'une ancienne consigne récupéré par échange ou déduit lors de cette livraison. Saisissez 0 si rien n'a été récupéré.</small></label>}
          {deliveryProduct?.container_type==="returnable"&&<label className="field"><span>Bouteilles vides remises au fournisseur</span><input type="number" min="0" max={deliveryBalance} step="1" value={deliveryForm.empty_bottles_returned} onChange={e=>setDeliveryForm(f=>({...f,empty_bottles_returned:e.target.value}))}/><small className="form-hint">Disponibles : {deliveryBalance} bouteille(s) vide(s).</small></label>}
          <label className="field"><span>Date de livraison</span><input type="date" value={deliveryForm.delivery_date} onChange={e=>setDeliveryForm(f=>({...f,delivery_date:e.target.value}))}/></label>
          <label className="field"><span>Référence / numéro de reçu (facultatif)</span><input value={deliveryForm.reference} onChange={e=>setDeliveryForm(f=>({...f,reference:e.target.value}))}/></label>
          <label className="field"><span>Notes (facultatif)</span><textarea rows="2" value={deliveryForm.notes} onChange={e=>setDeliveryForm(f=>({...f,notes:e.target.value}))}/></label>
          <button className="btn primary" disabled={saving||!deliveryForm.packaging_id||!deliveryForm.supplier_id}>Enregistrer l'approvisionnement</button>
        </form>
      </section>
      <section className="section-card"><div className="section-head"><div><h2>Historique des approvisionnements</h2><p>Les livraisons, les quantités et les consignes payées.</p></div></div>
        {!deliveries.length?<p className="muted">Aucun approvisionnement enregistré.</p>:<div className="simple-list">{deliveries.slice(0,deliveriesVisible).map(d=>{const supplier=suppliers.find(s=>s.id===d.supplier_id);const items=deliveryItems.filter(i=>i.delivery_id===d.id);const deposits=deliveryDeposit(d.id);return <div className="simple-row" key={d.id}><div className="recent-info"><b>{supplier?.name||"Fournisseur"} · {items.map(i=>i.product_name+" ("+i.package_quantity+" "+i.packaging_name+", "+i.base_quantity+" unités)").join(", ")}</b><small>{dateLabel(d.delivery_date)}{d.reference?" · "+d.reference:""}</small></div><div className="recent-right"><b>{money(d.goods_total)}</b>{isManager&&items.some(i=>products.find(p=>p.id===i.product_id)?.container_type==="returnable")&&<small>Consigne payée : {money(deposits.paid)} · récupérée : {money(deposits.recovered)}</small>}</div></div>})}</div>}{deliveries.length>deliveriesVisible&&<div className="load-more-wrap"><button className="btn outline" onClick={()=>setDeliveriesVisible(n=>n+20)}>Afficher plus</button></div>}
      </section>
    </div>}

    {tab==="returns" && <div className="beverage-grid">
      <section className="section-card"><div className="section-head"><div><h2>Retourner des bouteilles vides</h2><p>Enregistrez les bouteilles remises au dépôt et les bouteilles pleines reçues en échange.</p></div></div>
        <form className="form-stack" onSubmit={saveReturn}>
          <label className="field"><span>Fournisseur</span><select value={returnForm.supplier_id} onChange={e=>setReturnForm(f=>({...f,supplier_id:e.target.value}))} required><option value="">Choisir un fournisseur</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.name}{!s.active?" (désactivé)":""}</option>)}</select></label>
          <label className="field"><span>Boisson concernée</span><select value={returnForm.product_id} onChange={e=>setReturnForm(f=>({...f,product_id:e.target.value,empty_quantity:""}))} required><option value="">Choisir une boisson</option>{returnableProducts.map(p=><option key={p.id} value={p.id}>{p.name}{!p.active?" (inactif)":""}</option>)}</select></label>
          <div className="alert success">Bouteilles vides disponibles : <b>{returnBalance}</b></div>
          <label className="field"><span>Nombre de bouteilles vides remises</span><input type="number" min="1" max={returnBalance} step="1" value={returnForm.empty_quantity} onChange={e=>setReturnForm(f=>({...f,empty_quantity:e.target.value}))} required/></label>
          <label className="field"><span>Bouteilles pleines reçues en échange</span><input type="number" min="0" step="1" value={returnForm.full_units_received} onChange={e=>setReturnForm(f=>({...f,full_units_received:e.target.value}))}/><small className="form-hint">Ces bouteilles seront ajoutées au stock. Mettez 0 si le fournisseur ne livre pas encore les pleines.</small></label>
          {isManager?<label className="field"><span>Mode de récupération de la consigne</span><select value={returnForm.return_mode} onChange={e=>setReturnForm(f=>({...f,return_mode:e.target.value}))}><option value="exchange">Échange contre des bouteilles pleines</option><option value="cash">Remboursement en argent</option><option value="credit">Déduction sur une prochaine commande</option></select></label>:<div className="alert success">Les retours sont enregistrés comme des échanges contre des bouteilles pleines.</div>}
          {isManager&&<label className="field"><span>Montant de consigne récupéré (FCFA)</span><input type="number" min="0" step="1" value={returnForm.deposit_recovered} onChange={e=>setReturnForm(f=>({...f,deposit_recovered:e.target.value}))}/><small className="form-hint">Saisissez 0 si aucune somme n'a été récupérée ou créditée.</small></label>}
          <label className="field"><span>Notes (facultatif)</span><textarea rows="2" value={returnForm.notes} onChange={e=>setReturnForm(f=>({...f,notes:e.target.value}))}/></label>
          <button className="btn primary" disabled={saving||!returnForm.product_id||!returnForm.supplier_id}>Enregistrer le retour</button>
        </form>
      </section>
      <section className="section-card"><div className="section-head"><div><h2>Historique des retours</h2><p>Bouteilles vides remises et bouteilles pleines reçues.</p></div></div>
        {!returns.length?<p className="muted">Aucun retour enregistré.</p>:<div className="simple-list">{returns.slice(0,returnsVisible).map(r=>{const s=suppliers.find(x=>x.id===r.supplier_id);const p=products.find(x=>x.id===r.product_id);const recovered=returnDeposit(r.id);return <div className="simple-row" key={r.id}><div className="recent-info"><b>{s?.name||"Fournisseur"} · {p?.name||"Boisson"}</b><small>{dateLabel(r.return_date)} · {r.empty_quantity} vide(s) remises · {r.full_units_received} pleine(s) reçues · {({exchange:"Échange",cash:"Argent",credit:"Crédit"}[r.return_mode]||r.return_mode)}</small></div><div className="recent-right">{isManager&&<><b>{money(recovered)}</b><small>Consigne récupérée</small></>}</div></div>})}</div>}{returns.length>returnsVisible&&<div className="load-more-wrap"><button className="btn outline" onClick={()=>setReturnsVisible(n=>n+20)}>Afficher plus</button></div>}
      </section>
    </div>}

    {tab==="promotions" && <div className="beverage-grid">
      {isManager&&<section className="section-card"><div className="section-head"><div><h2>{promotionForm.id?"Modifier la promotion":"Créer une promotion"}</h2><p>Chaque maquis choisit les boissons qu'il souhaite promouvoir.</p></div></div>
        <form className="form-stack" onSubmit={savePromotion}>
          <label className="field"><span>Boisson</span><select value={promotionForm.product_id} onChange={e=>setPromotionForm(f=>({...f,id:"",product_id:e.target.value}))} required><option value="">Choisir une boisson</option>{beverageProducts.map(p=><option key={p.id} value={p.id}>{p.name} · {money(p.sale_price)} l'unité</option>)}</select></label>
          <div className="form-row"><label className="field"><span>Nombre d'unités</span><input type="number" min="2" step="1" value={promotionForm.quantity_required} onChange={e=>setPromotionForm(f=>({...f,quantity_required:e.target.value}))} required/></label><label className="field"><span>Prix promotionnel (FCFA)</span><input type="number" min="1" step="1" value={promotionForm.promotional_price} onChange={e=>setPromotionForm(f=>({...f,promotional_price:e.target.value}))} required/></label></div>
          <div className="alert success">{promotionForm.quantity_required||0} unités pour {money(promotionForm.promotional_price)} au lieu de {money(Number(promotionForm.quantity_required||0)*Number(beverageProducts.find(p=>p.id===promotionForm.product_id)?.sale_price||0))}</div>
          <label className="field"><span>Début de la promotion (facultatif)</span><input type="datetime-local" value={promotionForm.starts_at} onChange={e=>setPromotionForm(f=>({...f,starts_at:e.target.value}))}/></label>
          <label className="field"><span>Fin de la promotion (facultatif)</span><input type="datetime-local" value={promotionForm.ends_at} onChange={e=>setPromotionForm(f=>({...f,ends_at:e.target.value}))}/></label>
          <button className="btn primary" disabled={saving||!promotionForm.product_id}>{promotionForm.id?"Enregistrer les modifications":"Créer la promotion"}</button>
        </form>
      </section>}
      <section className="section-card"><div className="section-head"><div><h2>Promotions du maquis</h2><p>Une promotion est appliquée automatiquement aux commandes lorsque la quantité est atteinte.</p></div></div>
        {!promotions.length?<p className="muted">Aucune promotion créée.</p>:<div className="simple-list">{promotions.map(p=>{const product=products.find(x=>x.id===p.product_id);return <div className="simple-row" key={p.id}><div className="recent-info"><b>{product?.name||"Boisson"} · {p.quantity_required} pour {money(p.promotional_price)}</b><small>{p.active?"Active":"Désactivée"} · {p.starts_at?dateLabel(p.starts_at):"Sans date de début"}{p.ends_at?" au "+dateLabel(p.ends_at):""}</small></div><div className="row">{isManager&&p.active&&<button className="btn outline" onClick={()=>{setPromotionForm({id:p.id,product_id:p.product_id,quantity_required:String(p.quantity_required),promotional_price:String(p.promotional_price),starts_at:toLocalInput(p.starts_at),ends_at:toLocalInput(p.ends_at),active:true});window.scrollTo({top:0,behavior:"smooth"});}}>Modifier</button>}{isManager&&p.active&&<button className="btn outline" onClick={()=>deactivatePromotion(p)}>Désactiver</button>}</div></div>})}</div>}
      </section>
    </div>}
  </div>;
}
