import { Koios, walletFromSeed, getAddressDetails } from '@lucid-evolution/lucid';
import { readPreprodConfig, PREPROD_API } from '../dist/config.js';
try {
  const config=readPreprodConfig();
  const { address }=walletFromSeed(config.mnemonic,{network:'Preprod'});
  const credential=getAddressDetails(address).paymentCredential;
  if(credential?.type!=='Key'||credential.hash!==config.relayerKeyHash) throw Error('Relayer hash mismatch');
  const provider=new Koios(PREPROD_API,config.token);
  const utxos=await provider.getUtxos(address);
  const lovelace=utxos.reduce((total,utxo)=>total+(utxo.assets.lovelace??0n),0n);
  const adaOnly=utxos.filter(utxo=>Object.keys(utxo.assets).every(asset=>asset==='lovelace'));
  const adaOnlyBalance=adaOnly.reduce((total,utxo)=>total+(utxo.assets.lovelace??0n),0n);
  console.log('Network: Preprod');
  console.log('Wallet address:',address);
  console.log('Relayer hash matches: yes');
  console.log('UTxO count:',utxos.length);
  console.log('Total test lovelace:',lovelace.toString());
  console.log('ADA-only UTxOs:',adaOnly.length);
  console.log('ADA-only test lovelace:',adaOnlyBalance.toString());
  if(!utxos.length) console.log('No testnet funding inputs found.');
} catch { console.error('Wallet diagnostic failed: check local configuration and Koios connectivity.');process.exitCode=1; }
