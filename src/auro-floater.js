// Copyright (c) 2025 Alaska Airlines. All right reserved. Licensed under the Apache-2.0 license
// See LICENSE in the project root for license information.

// ---------------------------------------------------------------------

import { AuroDependencyVersioning } from "@aurodesignsystem/auro-library/scripts/runtime/dependencyTagVersioning.mjs";
import AuroFloatingUI from "@aurodesignsystem/auro-library/scripts/runtime/floatingUI.mjs";
import { LitElement } from "lit";
import { html } from "lit/static-html.js";

import { AuroFloaterBib } from "./auro-floater-bib.js";
import drawerVersion from "./drawerVersion.js";

/**
 * @internal
 */
export class AuroFloater extends LitElement {
  constructor(behavior) {
    super();

    /**
     * @private
     */
    this.behavior = behavior;

    /**
     * @private
     */
    this.floater = undefined;

    /**
     * @private
     */
    this._showGeneration = 0;

    const tagPrefix = `${this.floaterConfig.prefix.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}-bib`;

    /**
     * @private
     */
    this.floaterBibTag = AuroDependencyVersioning.prototype.generateTag(
      tagPrefix,
      drawerVersion,
      AuroFloaterBib,
    );
  }

  /**
   * @ignore
   * The configuration for floatingUI.
   * @returns {object} The floater configuration object.
   */
  get floaterConfig() {
    return {
      prefix: "auroFloater",
    };
  }

  // function to define props used within the scope of this component
  static get properties() {
    return {
      /**
       * Opens the drawer. To close it, remove the `open` attribute. In JavaScript, use the `open` property instead.
       * @category behavior
       */
      isPopoverVisible: {
        attribute: "open",
        type: Boolean,
        reflect: true,
      },

      /**
       * @private
       * The element to focus when the drawer is closed.
       */
      triggerElement: {
        attribute: false,
      },
    };
  }

  /**
   * Opens the drawer. To close it, set the property to `false`. Reads as `true` while the drawer is open.
   * @type {boolean}
   * @category behavior
   */
  get open() {
    return Boolean(this.isPopoverVisible);
  }

  set open(value) {
    this.isPopoverVisible = Boolean(value);
  }

  /**
   * Gets the text that names the dialog for screen readers.
   * @private
   * @returns {string | undefined} The text of the trigger element, or undefined if there is no trigger.
   */
  getBibLabel() {
    return this.triggerElement?.textContent.trim();
  }

  firstUpdated() {
    this.floater = new AuroFloatingUI(this, this.behavior);

    this.floater.configure(this, this.floaterConfig.prefix);

    // Handle Escape key via native dialog cancel event.
    // Always preventDefault in the bib; here we decide whether to actually close.
    this.bib.addEventListener("dialog-cancel", () => {
      if (this.modal) {
        return; // Modal drawers ignore Escape.
      }
      this.hide();
    });

    // Handle backdrop clicks — close unless this is a modal drawer.
    this.bib.addEventListener("dialog-backdrop-click", () => {
      if (this.modal) {
        return; // Modal drawers require an explicit action to close.
      }
      if (AuroFloatingUI.topOpeningFloatingUI !== this.floater) {
        return; // there is another floatingUI that is currently visible, so ignore backdrop clicks on this one
      }
      this.hide();
    });
  }

  disconnectedCallback() {
    if (this.floater) {
      this.hide("disconnect");
    }

    super.disconnectedCallback();
  }

  updated(changedProperties) {
    this.floater.handleUpdate(changedProperties);

    if (changedProperties.has("triggerElement")) {
      this.floater.configure(this, this.floaterConfig.prefix);

      // Use bibLabel + aria-labelledby on the <dialog> instead of aria-label
      // directly — iOS VoiceOver does not reliably read aria-label on <dialog>.
      this.bib.bibLabel = this.getBibLabel();
    }

    if (changedProperties.has("isPopoverVisible")) {
      if (this.isPopoverVisible) {
        this.show();
      } else {
        this.hide();
      }
    }
  }

  /**
   * Opens the drawer, the same as setting the `open` attribute.
   */
  async show() {
    // How the native dialog opens depends on the drawer's mode:
    // - `nested`: `setAttribute("open", "")` to anchor within the parent container.
    // - `!modal && !nested`: `showPopover()` to keep positional CSS intact
    //   without taking on `showModal()`'s native modal semantics — `dialog.open`
    //   is not set and the background is never made inert. Browsers without the
    //   Popover API fall back to `dialog.show()`, which does set `dialog.open`
    //   but is likewise non-modal. Focus is still contained on every path:
    //   auro-drawer-content installs a `FocusTrap` regardless of how the dialog
    //   was opened, not just on the `showModal()` one.
    // - `modal && !nested`: `showModal()` for native focus containment and top-layer rendering.
    const generation = ++this._showGeneration;
    clearTimeout(this._closeTimeout);
    if (!this.floater) {
      await this.updateComplete;
    }
    this.floater.showBib();
    if (!this.bib?.dialog) {
      await this.bib?.updateComplete;
    }
    // If hide() was called while we awaited, abort — the dialog should stay closed.
    if (!this.bib?.dialog || this._showGeneration !== generation) {
      return;
    }

    const nested = this.nested ?? false;
    const modal = this.modal ?? false;
    const dialog = this.bib.dialog;

    if (nested) {
      dialog.setAttribute("open", "");
    } else if (!modal) {
      if (typeof dialog.showPopover === "function") {
        dialog.setAttribute("popover", "manual");
        if (!dialog.matches(":popover-open")) {
          dialog.showPopover();
        }
      } else {
        // Fallback for browsers without the Popover API
        dialog.removeAttribute("popover");
        if (!dialog.open) {
          dialog.show();
        }
      }
    } else {
      dialog.removeAttribute("popover");
      if (!dialog.open) {
        dialog.showModal();
      }
    }
  }

  /**
   * Closes the drawer, the same as removing the `open` attribute.
   * @param {string} [eventType] - The reason the drawer is closing. It's passed to the `auroDrawer-toggled` event as `detail.eventType`, which is `unknown` when omitted.
   */
  hide(eventType = undefined) {
    // Invalidate any in-flight show() that is awaiting bib.updateComplete so it
    // does not open the dialog after this hide() call completes.
    this._showGeneration++;
    // Cancel any in-flight close timer so a rapid hide→show sequence doesn't
    // let a stale timeout fire and close the dialog that was just reopened.
    clearTimeout(this._closeTimeout);

    // Capture now — floater.disconnect() may move or nullify this.bib before
    // the deferred close fires (e.g. when the element is removed from the DOM).
    const dialog = this.bib?.dialog;
    if (dialog?.open) {
      // Modal and nested drawers (showModal() / setAttribute('open')), and
      // non-modal drawers on browsers without the Popover API (dialog.show()).
      this._closeTimeout = setTimeout(() => {
        if (dialog.open) {
          dialog.close();
        }
      }, 300);
    } else if (typeof dialog?.hidePopover === "function" && dialog.matches?.(':popover-open')) {
      // Non-modal drawers opened via showPopover() — that path never sets
      // dialog.open, so the popover stays in the top layer unless hidePopover()
      // is called.
      // Guard on hidePopover support: matches(':popover-open') throws a SyntaxError
      // on browsers that don't implement the Popover API.
      this._closeTimeout = setTimeout(() => {
        if (dialog.matches?.(':popover-open')) {
          dialog.hidePopover();
        }
        // Always remove the attribute: show() for modal already does this before
        // showModal(); mirroring it here keeps the element in a clean state after
        // close and avoids stale [popover] CSS matching on a hidden drawer.
        dialog.removeAttribute("popover");
      }, 300);
    }
    this.floater.hideBib(eventType);

    if (eventType === "disconnect") {
      this.floater.disconnect();
    }
  }

  render() {
    return html`
      <${this.floaterBibTag} id="bib"
      ?data-show=${this.isPopoverVisible}
      ?onBackdrop="${this.floaterConfig.backdrop}">
        <slot></slot>
      </${this.floaterBibTag}>
    `;
  }
}
