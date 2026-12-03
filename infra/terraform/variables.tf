variable "project" {
  description = "Resource name prefix (lowercase brand name)"
  type        = string
  default     = "vaultstream"
}

variable "environment" {
  description = "staging | prod"
  type        = string
}

variable "region" {
  type    = string
  default = "ap-south-1"
}

variable "vpc_cidr" {
  type    = string
  default = "10.40.0.0/16"
}

variable "db_instance_class" {
  type    = string
  default = "db.t4g.medium"
}

variable "redis_node_type" {
  type    = string
  default = "cache.t4g.small"
}
