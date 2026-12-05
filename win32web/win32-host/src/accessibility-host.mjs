// Decision 0150 (Stage 418), lane E of #329: the accessibility entries the WinForms reference app binds before
// its first idle (lane F's Stage 401 capture): OLEACC CreateStdAccessibleObject and LresultFromObject, and
// UIAutomationCore UiaClientsAreListening and UiaRaiseAutomationEvent.
//
// A launch has no assistive technology attached: no UI Automation client listens, and no MSAA client sends
// WM_GETOBJECT. UiaClientsAreListening therefore reports FALSE, so WinForms raises no UIA events. (Windows
// often reports TRUE, because system components listen; Stage 418 records that as a profile difference.)
// The other entries answer the inputs Windows rejects with its recorded codes. Creating or marshalling an
// accessible object needs a COM object model of the window, which is not modelled, so those calls are
// diagnosed.
import { nativeBytes } from "./native-imports.mjs";

const eInvalidArg = 0x80070057 | 0, eFail = 0x80004005 | 0;
const uiaRootObjectId = -25;

export function createAccessibilityRegistry() {
    return {
        // CreateStdAccessibleObject(hwnd, idObject, riid, ppvObject): a null ppvObject is E_INVALIDARG; a null
        // window is E_FAIL with the output cleared.
        "oleacc!CreateStdAccessibleObject": (state, window, objectId, iid, result) => {
            if ((result >>> 0) === 0) return eInvalidArg;
            if ((window >>> 0) === 0) {
                new DataView(nativeBytes(state, result, 4).buffer).setUint32(result >>> 0, 0, true);
                return eFail;
            }
            throw new Error("StandardWasm: oleacc CreateStdAccessibleObject for window " + window +
                " is not modelled: a launch has no MSAA object model.");
        },
        // LresultFromObject(riid, wParam, punk): a null object is E_INVALIDARG.
        "oleacc!LresultFromObject": (state, iid, wParam, unknown) => {
            if ((unknown >>> 0) === 0) return eInvalidArg;
            throw new Error("StandardWasm: oleacc LresultFromObject is not modelled: a launch has no MSAA clients to marshal to.");
        },
        "uiautomationcore!UiaClientsAreListening": () => 0,
        // Decision 0157 (Stage 492): the entries lane F's interaction capture (#474) shows WinForms binding when text
        // changes and when a window closes. A null provider or window gets Windows' recorded codes. A launch hands out no
        // UIA providers, so a real provider or a host provider for a live window is diagnosed.
        // UiaRaiseAutomationPropertyChangedEvent(pProvider, id, oldValue, newValue): each VARIANT arrives as four words
        // (decision 0164) and is not read.
        "uiautomationcore!UiaRaiseAutomationPropertyChangedEvent": (state, provider, propertyId) => {
            if ((provider >>> 0) === 0) return eInvalidArg;
            throw new Error("StandardWasm: uiautomationcore UiaRaiseAutomationPropertyChangedEvent " + propertyId +
                " is not modelled; UiaClientsAreListening reports that no client listens in a launch.");
        },
        // UiaReturnRawElementProvider(hwnd, wParam, lParam, el): with no provider, WinForms' release on close (lParam 0) is
        // 0, and answering UiaRootObjectId is E_INVALIDARG.
        "uiautomationcore!UiaReturnRawElementProvider": (state, window, wParam, lParam, provider) => {
            if ((provider >>> 0) === 0 && lParam === 0) return 0;
            if ((provider >>> 0) === 0 && lParam === uiaRootObjectId) return eInvalidArg;
            throw new Error("StandardWasm: uiautomationcore UiaReturnRawElementProvider for object " + lParam +
                " with provider " + provider + " is not modelled: a launch has no UIA clients to marshal to.");
        },
        "uiautomationcore!UiaDisconnectProvider": (state, provider) => {
            if ((provider >>> 0) === 0) return eInvalidArg;
            throw new Error("StandardWasm: uiautomationcore UiaDisconnectProvider is not modelled: a launch hands out no providers.");
        },
        // UiaHostProviderFromHwnd(hwnd, ppProvider): a null output or window 0 is E_INVALIDARG (the output cleared).
        "uiautomationcore!UiaHostProviderFromHwnd": (state, window, result) => {
            if ((result >>> 0) === 0) return eInvalidArg;
            if ((window >>> 0) === 0) {
                new DataView(nativeBytes(state, result, 4).buffer).setUint32(result >>> 0, 0, true);
                return eInvalidArg;
            }
            throw new Error("StandardWasm: uiautomationcore UiaHostProviderFromHwnd for window " + window +
                " is not modelled: a launch has no UIA host providers.");
        },
        // UiaRaiseAutomationEvent(pProvider, id): a null provider is E_INVALIDARG.
        "uiautomationcore!UiaRaiseAutomationEvent": (state, provider, eventId) => {
            if ((provider >>> 0) === 0) return eInvalidArg;
            throw new Error("StandardWasm: uiautomationcore UiaRaiseAutomationEvent " + eventId +
                " is not modelled; UiaClientsAreListening reports that no client listens in a launch.");
        },
    };
}
