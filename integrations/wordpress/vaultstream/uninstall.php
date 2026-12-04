<?php
/**
 * Removes the plugin's options, the API secret included, when it is deleted.
 *
 * @package Vaultstream
 */

declare(strict_types=1);

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

delete_option( 'vaultstream_settings' );
delete_option( 'vaultstream_api_secret' );
