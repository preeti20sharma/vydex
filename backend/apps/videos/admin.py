from django.contrib import admin

from .models import Folder, MediaFile, Rendition, Tag, Video


class RenditionInline(admin.TabularInline):
    model = Rendition
    extra = 0
    fields = ("version", "package", "kind", "width", "height", "bitrate", "size_bytes")
    readonly_fields = fields
    can_delete = False


class MediaFileInline(admin.TabularInline):
    model = MediaFile
    fk_name = "video"
    extra = 0
    fields = ("version", "kind", "key", "size_bytes", "width", "height", "custom")
    readonly_fields = fields
    can_delete = False


@admin.register(Video)
class VideoAdmin(admin.ModelAdmin):
    list_display = ("title", "public_id", "organization", "status", "progress", "created_at")
    list_filter = ("status",)
    search_fields = ("title", "public_id", "organization__name")
    raw_id_fields = ("organization", "folder", "poster", "created_by", "deleted_by")
    readonly_fields = ("public_id", "upload_id", "source_key", "probe", "storage_bytes")
    inlines = (RenditionInline, MediaFileInline)


@admin.register(Folder)
class FolderAdmin(admin.ModelAdmin):
    list_display = ("name", "parent", "organization")
    search_fields = ("name", "organization__name")
    raw_id_fields = ("organization", "parent")


@admin.register(Tag)
class TagAdmin(admin.ModelAdmin):
    list_display = ("name", "organization")
    search_fields = ("name",)
    raw_id_fields = ("organization",)
